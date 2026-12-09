// Copyright (C) 2026 Joey Kot <joey.kot.x@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

(function () {
  'use strict';

  const UNFINISHED_RESPONSES = new Set(['failed', 'incomplete', 'cancelled', 'canceled', 'in_progress', 'queued']);
  const CHAT_FAILURE_REASONS = new Set([
    'length', 'content_filter', 'tool_calls', 'function_call', 'insufficient_system_resource', 'aborted'
  ]);
  const CLAUDE_FAILURE_REASONS = new Set([
    'max_tokens', 'tool_use', 'pause_turn', 'refusal', 'model_context_window_exceeded'
  ]);
  const RETRYABLE_ERRORS = new Set([
    'overloaded_error', 'rate_limit_error', 'rate_limit_exceeded', 'api_error', 'server_error', 'timeout_error'
  ]);

  function readText(content, type) {
    if (typeof content === 'string') return content;
    if (!Array.isArray(content)) return '';
    return content.map((part) => {
      if (typeof part === 'string' && !type) return part;
      if (part?.thought === true || (type && part?.type !== type)) return '';
      return typeof part?.text === 'string' ? part.text : '';
    }).join('');
  }

  function firstChoice(choices) {
    return Array.isArray(choices) ? choices.find((choice) => Number(choice?.index ?? 0) === 0) : undefined;
  }

  function throwIfServiceError(root, kind = root?.type) {
    let detail = root?.error || root?.response?.error;
    if (kind === 'error' || kind === 'response.failed') detail ||= root;
    if (root?.code && root.code !== '0' && typeof root.message === 'string') detail ||= root;
    const base = root?.base_resp;
    if (Number(base?.status_code)) {
      detail ||= { code: base.status_code, message: base.status_msg };
    }
    if (!detail) return;

    const code = detail.code ?? detail.type;
    const message = detail.message || (typeof detail === 'string' ? detail : 'Service error');
    const description = [code, detail.param ?? detail.parameter, message].filter(Boolean).join(' ');
    const error = new Error(`API error: ${description}`);
    const statuses = [detail.status_code, detail.status, detail.code, root?.status_code];
    error.apiStatus = statuses.map(Number).find((status) => status >= 400 && status <= 599) ?? null;
    error.retryable = RETRYABLE_ERRORS.has(code);
    throw error;
  }

  function incomplete(reason) {
    return new Error(`Translation response is incomplete (${reason}).`);
  }

  function checkFinishReason(provider, reason) {
    if (typeof reason !== 'string' || !reason || reason === 'null') return false;
    switch (provider.format) {
      case 'anthropic':
        if (CLAUDE_FAILURE_REASONS.has(reason)) throw incomplete(reason);
        return true;
      case 'gemini':
        if (reason === 'FINISH_REASON_UNSPECIFIED') return false;
        if (reason !== 'STOP' && reason !== 'FINISH_REASON_STOP') throw incomplete(reason);
        return true;
      case 'qwen_text':
      case 'qwen_multimodal':
        if (reason !== 'stop') throw incomplete(reason);
        return true;
      default:
        if (CHAT_FAILURE_REASONS.has(reason)) throw incomplete(reason);
        return true;
    }
  }

  function readResponsesText(root) {
    if (UNFINISHED_RESPONSES.has(root?.status)) throw incomplete(root.status);
    if (typeof root?.output_text === 'string' && root.output_text.trim()) return root.output_text;
    const messages = Array.isArray(root?.output) ? root.output.filter((item) => item?.type === 'message') : [];
    const content = messages.flatMap((message) => Array.isArray(message.content) ? message.content : []);
    const outputJson = content.find((part) => part?.type === 'output_json' && part.json != null);
    return outputJson ? JSON.stringify(outputJson.json) : readText(content, 'output_text');
  }

  function readJsonText(root, provider) {
    throwIfServiceError(root);
    switch (provider.format) {
      case 'responses':
        return readResponsesText(root);
      case 'anthropic':
        checkFinishReason(provider, root?.stop_reason);
        return readText(root?.content, 'text');
      case 'gemini': {
        const candidates = Array.isArray(root?.candidates) ? root.candidates : [];
        const candidate = candidates.find((item) => readText(item?.content?.parts).trim()) ?? candidates[0];
        checkFinishReason(provider, candidate?.finishReason);
        if (root?.promptFeedback?.blockReason) throw incomplete(root.promptFeedback.blockReason);
        return readText(candidate?.content?.parts);
      }
      case 'qwen_text':
      case 'qwen_multimodal': {
        const output = root?.output;
        const choices = Array.isArray(output?.choices) ? output.choices : [];
        const choice = choices.find((item) => readText(item?.message?.content).trim()) ?? choices[0];
        checkFinishReason(provider, choice?.finish_reason ?? output?.finish_reason);
        return readText(choice?.message?.content).trim() || readText(output?.text);
      }
      default: {
        const choice = root?.choices?.[0];
        checkFinishReason(provider, choice?.finish_reason);
        return readText(choice?.message?.content);
      }
    }
  }

  function* readSseEvents(raw) {
    let name = '';
    let data = [];
    for (const line of raw.replace(/^\uFEFF/, '').split(/\r\n|\r|\n/)) {
      if (line === '') {
        if (data.length) yield { name, data: data.join('\n') };
        name = '';
        data = [];
      } else if (line.startsWith('event:')) {
        name = line.slice(6).replace(/^ /, '');
      } else if (line.startsWith('data:')) {
        data.push(line.slice(5).replace(/^ /, ''));
      }
    }
    if (data.length) yield { name, data: data.join('\n') };
  }

  function readStreamText(raw, provider, requestBody) {
    const { format } = provider;
    let text = '';
    let finalText = '';
    let qwenSnapshot = '';
    let completed = false;
    let usage;
    for (const event of readSseEvents(raw)) {
      if (['ping', 'heartbeat', 'keepalive'].includes(event.name)) continue;
      if (!event.data.trim()) continue;
      if (event.data.trim() === '[DONE]') {
        if (['anthropic', 'chat', 'minimax', 'responses'].includes(format)) completed = true;
        continue;
      }

      let root;
      try {
        root = JSON.parse(event.data);
      } catch {
        throw new Error('Invalid JSON event in translation stream.');
      }
      const kind = root?.type || event.name;
      throwIfServiceError(root, kind);
      const eventUsage = root?.response?.usage ?? root?.message?.usage ?? root?.usageMetadata ?? root?.usage;
      usage = mergeStreamUsage(usage, eventUsage);

      switch (format) {
        case 'responses':
          if (kind === 'response.output_text.delta') text += readText(root.delta);
          if (kind === 'response.incomplete') throw incomplete(root.response?.incomplete_details?.reason || kind);
          if (kind === 'response.cancelled' || kind === 'response.canceled') throw incomplete(kind);
          if (kind === 'response.completed') {
            finalText = readResponsesText(root.response ?? root);
            completed = true;
          }
          break;
        case 'anthropic':
          if (kind === 'content_block_start' && root.content_block?.type === 'text') {
            text += readText(root.content_block.text);
          }
          if (kind === 'content_block_delta' && root.delta?.type === 'text_delta') text += readText(root.delta.text);
          if (kind === 'message_delta') checkFinishReason(provider, root.delta?.stop_reason);
          if (kind === 'message_stop') completed = true;
          break;
        case 'gemini': {
          const candidate = firstChoice(root?.candidates);
          if (root?.promptFeedback?.blockReason) throw incomplete(root.promptFeedback.blockReason);
          text += readText(candidate?.content?.parts);
          completed = checkFinishReason(provider, candidate?.finishReason) || completed;
          break;
        }
        case 'qwen_text':
        case 'qwen_multimodal': {
          const choice = firstChoice(root?.output?.choices);
          const chunk = readText(choice?.message?.content) || readText(root?.output?.text);
          text += chunk;
          if (chunk && qwenSnapshot !== null) {
            qwenSnapshot = chunk.startsWith(qwenSnapshot) ? chunk : null;
          }
          completed = checkFinishReason(provider, choice?.finish_reason ?? root?.output?.finish_reason) || completed;
          break;
        }
        default: {
          const choice = firstChoice(root?.choices);
          text += readText(choice?.delta?.content);
          const message = readText(choice?.message?.content);
          if (message) finalText = message;
          completed = checkFinishReason(provider, choice?.finish_reason) || completed;
        }
      }
    }
    if (!completed) throw incomplete('stream ended before completion');
    // A proxy may return cumulative frames even when the request asked for deltas.
    if (qwenSnapshot && qwenSnapshot !== text &&
        (requestBody.parameters?.incremental_output !== true || isCompleteTranslation(qwenSnapshot))) {
      finalText = qwenSnapshot;
    }
    return { text: (finalText || text).trim(), usage };
  }

  function isCompleteTranslation(text) {
    try {
      const segments = parseTranslationResponse(text);
      return segments.length > 0 && segments.every((item) => typeof item?.id === 'string' && typeof item.text === 'string');
    } catch {
      return false;
    }
  }

  function mergeStreamUsage(previous, current) {
    if (!current) return previous;
    const merged = { ...previous };
    for (const [field, value] of Object.entries(current)) {
      if (value == null) continue;
      if (field === 'prompt_tokens_details' || field === 'input_tokens_details') {
        const counters = Object.entries(value).filter(([, tokens]) => tokens != null);
        merged[field] = { ...previous?.[field], ...Object.fromEntries(counters) };
      } else {
        merged[field] = value;
      }
    }
    return merged;
  }

  async function readTranslationResponse(response, provider, requestBody) {
    const raw = await response.text();
    if (/(?:^|[\r\n])(?:data:|event:)/.test(raw.replace(/^\uFEFF/, ''))) {
      return readStreamText(raw, provider, requestBody);
    }
    const json = await response.json();
    return { text: readJsonText(json, provider).trim(), usage: json?.usageMetadata ?? json?.usage };
  }

  function parseTranslationResponse(responseText) {
    const fenced = responseText.match(/^\s*```(?:json)?\s*([\s\S]*?)\s*```\s*$/i);
    const text = fenced ? fenced[1] : responseText;
    const firstTry = tryParseJsonValue(text);
    if (Array.isArray(firstTry)) return firstTry;
    if (firstTry && Array.isArray(firstTry.segments)) return firstTry.segments;
    if (firstTry && typeof firstTry === 'object') {
      throw invalidTranslation('Invalid structured output: missing segments array.');
    }

    const extracted = extractFirstJsonArrayString(text);
    if (extracted) {
      const secondTry = tryParseJsonValue(extracted);
      if (Array.isArray(secondTry)) return secondTry;
    }

    throw invalidTranslation('Failed to parse translation JSON array.');
  }

  function tryParseJsonValue(text) {
    try {
      return JSON.parse(text);
    } catch {
      return null;
    }
  }

  function validateTranslationResult(sourceSegments, translatedSegments) {
    if (!Array.isArray(translatedSegments)) {
      throw invalidTranslation('Translated result is not an array.');
    }

    if (translatedSegments.length !== sourceSegments.length) {
      throw invalidTranslation(
        `Segment length mismatch: source=${sourceSegments.length}, translated=${translatedSegments.length}`
      );
    }

    const translatedMap = new Map();
    for (const item of translatedSegments) {
      if (!item || typeof item.id !== 'string' || typeof item.text !== 'string') {
        throw invalidTranslation('Invalid translated segment shape.');
      }
      translatedMap.set(item.id, item.text);
    }

    if (translatedMap.size !== sourceSegments.length) {
      throw invalidTranslation('Translated ids are duplicated or missing.');
    }

    const reordered = [];
    for (const source of sourceSegments) {
      if (!translatedMap.has(source.id)) {
        throw invalidTranslation(`Missing translation id: ${source.id}`);
      }
      reordered.push({ id: source.id, text: translatedMap.get(source.id) || '' });
    }

    return reordered;
  }

  function invalidTranslation(message) {
    const error = new Error(message);
    error.retryable = true;
    return error;
  }

  function extractFirstJsonArrayString(text) {
    const start = text.indexOf('[');
    if (start < 0) return null;

    let depth = 0;
    let inString = false;
    let escaped = false;

    for (let i = start; i < text.length; i += 1) {
      const ch = text[i];

      if (inString) {
        if (escaped) {
          escaped = false;
        } else if (ch === '\\') {
          escaped = true;
        } else if (ch === '"') {
          inString = false;
        }
        continue;
      }

      if (ch === '"') {
        inString = true;
        continue;
      }

      if (ch === '[') depth += 1;
      if (ch === ']') {
        depth -= 1;
        if (depth === 0) {
          return text.slice(start, i + 1);
        }
      }
    }

    return null;
  }

  window.LocalBlockTranslatorProviderResponse = {
    readTranslationResponse,
    parseTranslationResponse,
    validateTranslationResult
  };
})();
