// Copyright (C) 2026 Joey Kot <joey.kot.x@gmail.com>
//
// This program is free software: you can redistribute it and/or modify
// it under the terms of the GNU General Public License as published by
// the Free Software Foundation, either version 3 of the License, or
// (at your option) any later version.
//
// This program is distributed WITHOUT ANY WARRANTY; without even the
// implied warranty of MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.
// See <https://www.gnu.org/licenses/> for more details.

(function () {
  'use strict';

  const { getProvider, isQwen, buildEndpoint, buildHeaders } = window.LocalBlockTranslatorProviders;
  const { readTranslationResponse } = window.LocalBlockTranslatorProviderResponse;
  const {
    OPENAI_CACHE_TTL_MS,
    supportsPromptCachePrewarm,
    withPromptCacheHints,
    withoutPromptCacheHints,
    getCacheUsage,
    getPrefixCacheRequest,
    withPrefixCache,
    withoutPrefixCache
  } = window.LocalBlockTranslatorProviderCache;
  const DEFAULT_REASONING_EFFORT = 'medium';
  const DEFAULT_REASONING_SUMMARY = 'auto';
  const DEFAULT_OUTPUT_FORMAT = 'json_schema';
  const DEFAULT_STRUCTURED_OUTPUT_AUTO_FALLBACK = true;
  const DEFAULT_QWEN_THINKING_BUDGET = 100;
  const QWEN_JSON_OUTPUT_INSTRUCTIONS = [
    '## Qwen JSON Output Format',
    'Return only a valid JSON object using this exact shape:',
    '{"segments":[{"id":"<segment id>","text":"<translated text>"}]}',
    'The JSON object must include every requested segment exactly once and preserve each segment id.'
  ].join('\n');
  const MESSAGE_TYPES = {
    API_REQUEST: 'API_REQUEST',
    PROVIDER_PREFIX_CACHE: 'PROVIDER_PREFIX_CACHE'
  };

  function createApiClient(deps) {
    const CONFIG = deps.config;
    const getErrorMessage = deps.getErrorMessage;
    const notify = deps.notify;
    const openAiPromptCacheMisses = new Map();
    let openAiPromptCachePrewarmPromise = null;

    function resetRuntimeState() {
      openAiPromptCacheMisses.clear();
      openAiPromptCachePrewarmPromise = null;
    }

    function buildTranslationRequestBody(config, provider, prompt, instructions) {
      const { id, format } = provider;
      const reasoningEffort = (config.reasoningEffort || '').trim() || DEFAULT_REASONING_EFFORT;
      const reasoningSummary = (config.reasoningSummary || '').trim() || DEFAULT_REASONING_SUMMARY;
      const outputFormat = (config.outputFormat || '').trim() || DEFAULT_OUTPUT_FORMAT;

      if (format === 'gemini') {
        const requestBody = {
          contents: buildGoogleContents(prompt),
          generationConfig: {
            thinkingConfig: buildGoogleThinkingConfig(reasoningEffort),
            ...buildOptionalGenerationParams(config, 'maxOutputTokens')
          }
        };
        const instructionText = String(instructions || '').trim();
        if (instructionText) {
          requestBody.systemInstruction = buildGoogleSystemInstruction(instructionText);
        }
        return requestBody;
      }

      if (id === 'openai_chat_completions') {
        const requestBody = {
          model: config.model,
          messages: buildChatCompletionsMessages(prompt, instructions),
          reasoning_effort: reasoningEffort,
          ...buildOptionalGenerationParams(config, 'max_completion_tokens')
        };
        applyOpenAiServiceTier(requestBody, config);
        return requestBody;
      }

      if (id === 'custom_openai_compatible') {
        const requestBody = {
          model: config.model,
          messages: buildSystemMessages(prompt, instructions),
          ...buildOptionalGenerationParams(config, 'max_tokens')
        };

        if (reasoningEffort && reasoningEffort !== 'none') {
          requestBody.reasoning_effort = reasoningEffort;
        }

        return requestBody;
      }

      if (id === 'deepseek_chat_completions') {
        const requestBody = {
          model: config.model,
          messages: buildSystemMessages(prompt, instructions),
          thinking: buildDeepSeekThinking(config, reasoningEffort),
          ...buildOptionalGenerationParams(config, 'max_tokens')
        };
        if (requestBody.thinking.type === 'enabled') {
          requestBody.reasoning_effort = buildDeepSeekReasoningEffort(reasoningEffort);
        }
        return requestBody;
      }

      if (isQwen(provider)) {
        const qwenInstructions = buildQwenSystemInstructions(instructions, outputFormat);
        const messages = buildSystemMessages(prompt, qwenInstructions);
        if (format === 'qwen_multimodal' && !config.legacyApiRouting) {
          for (const message of messages) message.content = [{ text: message.content }];
        }
        return {
          model: config.model,
          input: { messages },
          parameters: buildQwenParameters(config, reasoningEffort)
        };
      }

      if (id !== 'openai_responses') {
        return buildCompatibleRequestBody(config, provider, prompt, instructions);
      }

      const requestBody = {
        model: config.model,
        reasoning: {
          effort: reasoningEffort,
          summary: reasoningSummary
        },
        ...buildOptionalGenerationParams(config, 'max_output_tokens')
      };
      applyOpenAiServiceTier(requestBody, config);

      requestBody.input = buildResponsesInputWithDeveloperInstructions(prompt, instructions);

      return requestBody;
    }

    function buildCompatibleRequestBody(config, provider, prompt, instructions) {
      const { format, id } = provider;
      const model = config.model;
      if (id === 'moonshot_kimi_responses') {
        // Kimi applies this field before every input item.
        return {
          model,
          instructions,
          input: extractChatCompletionsUserContent(prompt),
          ...buildOptionalGenerationParams(config, 'max_output_tokens')
        };
      }
      if (format === 'responses') {
        return {
          model,
          input: provider.auth === 'azure'
            ? buildResponsesInputWithDeveloperInstructions(prompt, instructions)
            : buildSystemMessages(prompt, instructions),
          ...buildOptionalGenerationParams(config, 'max_output_tokens')
        };
      }
      if (format === 'anthropic') {
        return {
          model,
          system: instructions,
          max_tokens: 4096,
          messages: [{ role: 'user', content: extractChatCompletionsUserContent(prompt) }],
          ...buildOptionalGenerationParams(config, 'max_tokens')
        };
      }
      const tokenField = provider.auth === 'azure' ? 'max_completion_tokens' : 'max_tokens';
      return {
        model,
        messages: buildSystemMessages(prompt, instructions),
        ...buildOptionalGenerationParams(config, tokenField)
      };
    }

    function buildOptionalGenerationParams(config, tokenField) {
      const params = {};
      if (Number.isFinite(config.temperature)) params.temperature = config.temperature;
      if (Number.isFinite(config.maxOutputTokens)) params[tokenField] = config.maxOutputTokens;
      return params;
    }

    function getOutputModes(config, provider, outputFormat) {
      if (outputFormat !== 'json_schema') return provider.id === 'deepseek_chat_completions' ? ['text'] : [];
      const model = String(config.model || '').trim().toLowerCase();
      switch (provider.structured) {
        case 'anthropic_schema':
        case 'json_object':
          return [provider.structured];
        case 'google_schema':
          return config.legacyApiRouting
            ? ['google_legacy_schema', 'google_json_schema']
            : ['google_json_schema', 'google_openapi_schema'];
        case 'qwen_schema': {
          // DashScope publishes a narrower model list for Schema than for JSON Object.
          const supportsSchema = /^qwen(?:4-max|3\.7-(?:plus|flash|max)|3\.8-(?:flash|max))(?:-|$)/.test(model);
          return supportsSchema && !config.legacyApiRouting
            ? ['json_schema', 'json_object']
            : ['json_object'];
        }
        case 'kimi_schema':
          return /^(?:kimi-k3|kimi-k3\.1-pro)(?:-|$)/.test(model)
            ? ['json_schema', 'json_object']
            : ['json_object'];
        case 'best_effort_json_schema':
          return /^openai\/gpt-oss-(?:20b|120b)$/.test(model)
            ? ['json_schema', 'json_object']
            : ['best_effort_json_schema', 'json_object'];
        case 'minimax_schema':
          return model === 'minimax-text-01' ? ['named_json_schema'] : [];
        default:
          return [provider.structured, 'json_object'];
      }
    }

    function applyStructuredOutput(body, provider, mode) {
      switch (provider.format) {
        case 'gemini':
          body.generationConfig.responseMimeType = 'application/json';
          if (mode === 'google_json_schema') {
            body.generationConfig.responseJsonSchema = buildTranslationSchema();
          } else {
            body.generationConfig.responseSchema = buildGoogleResponseSchema(mode === 'google_legacy_schema');
          }
          break;
        case 'anthropic':
          body.output_config = { format: { type: 'json_schema', schema: buildTranslationSchema() } };
          break;
        case 'responses':
          body.text = {
            format: mode === 'json_object'
              ? { type: 'json_object' }
              : { type: 'json_schema', ...buildNamedTranslationSchema(mode) }
          };
          break;
        case 'qwen_text':
        case 'qwen_multimodal':
          body.parameters.response_format = buildChatResponseFormat(mode);
          break;
        case 'chat':
        case 'minimax':
          body.response_format = buildChatResponseFormat(mode);
          break;
      }
    }

    function buildChatResponseFormat(mode) {
      if (mode === 'json_object' || mode === 'text') return { type: mode };
      if (mode === 'cohere_schema') return { type: 'json_object', schema: buildTranslationSchema() };
      const schema = mode === 'raw_json_schema' ? buildTranslationSchema() : buildNamedTranslationSchema(mode);
      return { type: 'json_schema', json_schema: schema };
    }

    async function translate(prompt, instructions, options) {
      const config = { ...CONFIG };
      if (!config.apiKey) {
        throw new Error('CONFIG.apiKey is empty. Please set your API key first.');
      }

      const provider = getProvider(config.apiMode);
      const endpoint = buildEndpoint(config);
      const headers = buildHeaders(config);
      const timeoutMs = getRequestTimeoutMs(config);
      const request = { config, provider, endpoint, headers, timeoutMs };
      const outputFormat = (config.outputFormat || '').trim() || DEFAULT_OUTPUT_FORMAT;
      const outputModes = getOutputModes(config, provider, outputFormat);
      let modeIndex = 0;
      const uncachedBody = buildTranslationRequestBody(config, provider, prompt, instructions);
      let body = withPromptCacheHints(uncachedBody, provider, config, options?.placeholderRules === true);
      let cacheHintsActive = body !== uncachedBody;
      // Keep the baseline independent of the request while formats or thinking options are adjusted.
      if (!cacheHintsActive) body = { ...uncachedBody };
      if (provider.id === 'tencent_tokenhub' && /^[a-z\d_.:-]+$/i.test(body.prompt_cache_key)) {
        headers['X-Session-ID'] = body.prompt_cache_key;
      }
      let prefixCache = await resolveProviderPrefixCache(request, uncachedBody);
      if (prefixCache) body = withPrefixCache(body, prefixCache.kind, prefixCache.name);
      if (outputModes.length) {
        applyStructuredOutput(body, provider, outputModes[modeIndex]);
      } else if (outputFormat !== 'json_schema' && isQwen(provider)) {
        body.parameters.response_format = { type: 'text' };
      }

      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), timeoutMs);
      try {
        while (true) {
          try {
            const response = await postApiRequest(request, body, controller.signal);
            const { text, usage } = await readTranslationResponse(response, provider, body);
            if (!text) throw new Error(`${provider.label} response missing output text`);
            const cacheUsage = getCacheUsage(usage);
            logProviderCacheUsage(cacheUsage, request);
            recordOpenAiPromptCacheResult(cacheUsage, request, body);
            if (prefixCache?.kind === 'qianfan') updateProviderPrefixCache(prefixCache, 'touch');
            return text;
          } catch (error) {
            if (prefixCache && shouldRetryWithoutPrefixCache(error, prefixCache)) {
              const action = isStalePrefixCache(error) ? 'invalidate' : 'suppress';
              await updateProviderPrefixCache(prefixCache, action);
              body = withoutPrefixCache(body, uncachedBody, prefixCache.kind);
              prefixCache = null;
            } else if (cacheHintsActive && shouldRetryWithoutCacheHints(error, provider)) {
              body = withoutPromptCacheHints(body, uncachedBody);
              delete request.headers['X-Session-ID'];
              cacheHintsActive = false;
            } else if (shouldRetryWithQwenStreaming(error, request)) {
              request.headers = { ...request.headers, 'X-DashScope-SSE': 'enable' };
              body = { ...body, parameters: { ...body.parameters, incremental_output: true } };
            } else if (shouldRetryWithoutQwenThinking(error, provider, body)) {
              const parameters = { ...body.parameters };
              delete parameters.enable_thinking;
              body = { ...body, parameters };
            } else if (shouldRetryWithoutGoogleThinking(error, body, provider)) {
              body = cloneWithoutGoogleThinking(body);
              console.warn('[LocalBlockTranslator] Google thinkingConfig unsupported, retrying once without thinking config');
            } else if (outputModes[modeIndex] && shouldRetryWithDifferentOutput(error, config, provider)) {
              const tryOtherSchemaMode = outputModes[modeIndex + 1] && isSchemaSpecificError(getApiErrorDetail(error));
              modeIndex = tryOtherSchemaMode ? modeIndex + 1 : outputModes.length;
              body = cloneWithoutStructuredOutput(body);
              if (outputModes[modeIndex]) {
                applyStructuredOutput(body, provider, outputModes[modeIndex]);
                const alternate = outputModes[modeIndex] === 'json_object' ? 'JSON Object' : 'the alternate schema field';
                notify(`Structured output schema rejected. Retrying with ${alternate}.`, 'warn');
              } else {
                notify('The endpoint rejected the output format. Retrying with prompt-based JSON.', 'warn');
              }
            } else {
              throw error;
            }
          }
        }
      } finally {
        clearTimeout(timer);
      }
    }

    function buildChatCompletionsMessages(prompt, instructions) {
      const messages = [];
      const instructionText = String(instructions || '').trim();
      if (instructionText) {
        messages.push({
          role: 'developer',
          content: instructionText
        });
      }
      messages.push({
        role: 'user',
        content: extractChatCompletionsUserContent(prompt)
      });
      return messages;
    }

    function buildResponsesInputWithDeveloperInstructions(prompt, instructions) {
      const input = [];
      const instructionText = String(instructions || '').trim();
      if (instructionText) {
        input.push({
          type: 'message',
          role: 'developer',
          content: instructionText
        });
      }

      if (Array.isArray(prompt)) {
        input.push(...prompt);
      } else {
        input.push({
          type: 'message',
          role: 'user',
          content: [
            {
              type: 'input_text',
              text: extractChatCompletionsUserContent(prompt)
            }
          ]
        });
      }
      return input;
    }

    function applyOpenAiServiceTier(requestBody, config) {
      const serviceTier = String(config.serviceTier || '').trim().toLowerCase();
      if (serviceTier === 'fast' || serviceTier === 'ultrafast') {
        requestBody.service_tier = serviceTier;
      }
    }

    function logProviderCacheUsage(usage, request) {
      if (!request.config.debugProcessLog) return;
      const counts = [];
      if (usage.read !== undefined) counts.push('read=' + usage.read);
      if (usage.written !== undefined) counts.push('written=' + usage.written);
      if (counts.length) {
        console.info('[LocalBlockTranslator] ' + request.provider.label + ' prompt cache: ' + counts.join(', '));
      }
    }

    function recordOpenAiPromptCacheResult(usage, request, requestBody) {
      const { config, provider, endpoint } = request;
      if (!config.promptCachePrewarmEnabled || !supportsPromptCachePrewarm(provider, config.model)) return;
      if (requestBody.prompt_cache_options?.mode !== 'explicit' || usage.read === undefined) return;

      const prefix = requestBody.input.slice(0, 1);
      const scope = JSON.stringify([endpoint, requestBody.model, requestBody.prompt_cache_key, prefix, requestBody.text]);
      const state = openAiPromptCacheMisses.get(scope) ?? { count: 0, nextPrewarmAt: 0 };
      if (usage.read > 0 || usage.written > 0) {
        state.count = 0;
        return;
      }

      const now = Date.now();
      if (state.nextPrewarmAt > now) return;
      state.count += 1;
      openAiPromptCacheMisses.set(scope, state);
      const threshold = config.promptCachePrewarmMissThreshold;
      if (state.count < (Number.isInteger(threshold) && threshold > 0 ? threshold : 3)) return;
      if (openAiPromptCachePrewarmPromise) return;

      state.count = 0;
      state.nextPrewarmAt = now + OPENAI_CACHE_TTL_MS;
      const prewarmBody = {
        ...requestBody,
        input: prefix,
        prompt_cache_options: { ...requestBody.prompt_cache_options, prewarm: true }
      };
      const prewarm = postApiRequest(request, prewarmBody)
        .then(async (response) => {
          const result = await response.json();
          if (result?.status !== 'completed' || result.error) {
            throw new Error(result?.error?.message || 'Prewarm did not complete.');
          }
          if (config.debugProcessLog) {
            console.info('[LocalBlockTranslator] OpenAI Responses prompt cache prewarm completed.');
          }
        })
        .catch((error) => {
          if (config.debugProcessLog) {
            console.warn('[LocalBlockTranslator] OpenAI Responses prompt cache prewarm failed:', getErrorMessage(error));
          }
        })
        .finally(() => {
          if (openAiPromptCachePrewarmPromise === prewarm) openAiPromptCachePrewarmPromise = null;
        });
      openAiPromptCachePrewarmPromise = prewarm;
    }

    function buildSystemMessages(prompt, instructions) {
      const messages = [];
      const instructionText = String(instructions || '').trim();
      if (instructionText) {
        messages.push({
          role: 'system',
          content: instructionText
        });
      }
      messages.push({
        role: 'user',
        content: extractChatCompletionsUserContent(prompt)
      });
      return messages;
    }

    function buildQwenSystemInstructions(instructions, outputFormat) {
      const instructionText = String(instructions || '').trim();
      if (outputFormat !== 'json_schema') {
        return instructionText;
      }
      return [instructionText, QWEN_JSON_OUTPUT_INSTRUCTIONS].filter(Boolean).join('\n\n');
    }

    function buildQwenParameters(config, reasoningEffort) {
      const tokenField = config.legacyApiRouting || supportsDashScopeCompletionLimit(config.model)
        ? 'max_completion_tokens' : 'max_tokens';
      const parameters = {
        result_format: 'message',
        enable_thinking: config.qwenThinkingEnabled === true,
        ...buildOptionalGenerationParams(config, tokenField)
      };
      if (!config.legacyApiRouting) parameters.incremental_output = true;

      if (parameters.enable_thinking) {
        const thinkingBudget = Number.isFinite(config.qwenThinkingBudget)
          ? Math.max(1, Math.floor(config.qwenThinkingBudget))
          : DEFAULT_QWEN_THINKING_BUDGET;
        parameters.thinking_budget = thinkingBudget;
        parameters.reasoning_effort = buildQwenReasoningEffort(reasoningEffort);
      }

      return parameters;
    }

    function supportsDashScopeCompletionLimit(model) {
      const name = String(model || '').trim().toLowerCase();
      const qwen = name.match(/^qwen(\d+)(?:\.(\d+))?-(max|plus|flash)(?:-|$)/);
      if (qwen) {
        const [, major, minor = '0', family] = qwen;
        const minimumMinor = family === 'max' ? 7 : 5;
        return Number(major) >= 4 || (Number(major) === 3 && Number(minor) >= minimumMinor);
      }
      return /^deepseek-v(?:[4-9]|\d{2,})(?:[.-]|$)/.test(name) ||
        /^kimi-k(?:2\.[5-9]|[3-9])(?:[.-]|$)/.test(name) ||
        /^minimax-m(?:2\.[5-9]|[3-9])(?:[.-]|$)/.test(name) ||
        /^(?:zhipu\/)?glm-5(?:\.[1-3])?(?:-|$)/.test(name);
    }

    function buildQwenReasoningEffort(reasoningEffort) {
      return String(reasoningEffort || '').trim().toLowerCase() === 'max' ? 'max' : 'high';
    }

    function buildDeepSeekThinking(config, reasoningEffort) {
      const enabled = config.deepSeekThinkingEnabled !== false && reasoningEffort.toLowerCase() !== 'none';
      return { type: enabled ? 'enabled' : 'disabled' };
    }

    function buildDeepSeekReasoningEffort(reasoningEffort) {
      const effort = String(reasoningEffort || '').trim().toLowerCase();
      if (effort === 'none') return '';
      return effort === 'max' || effort === 'xhigh' ? 'max' : 'high';
    }

    function extractChatCompletionsUserContent(prompt) {
      if (typeof prompt === 'string') {
        return prompt;
      }

      const chunks = [];
      if (Array.isArray(prompt)) {
        for (const message of prompt) {
          collectTextContent(message?.content, chunks);
          if (typeof message?.text === 'string') {
            chunks.push(message.text);
          }
        }
      } else if (prompt && typeof prompt === 'object') {
        collectTextContent(prompt.content, chunks);
        if (typeof prompt.text === 'string') {
          chunks.push(prompt.text);
        }
      }

      const text = chunks.join('\n').trim();
      if (text) {
        return text;
      }

      try {
        return JSON.stringify(prompt);
      } catch {
        return String(prompt || '');
      }
    }

    function collectTextContent(content, chunks) {
      if (typeof content === 'string') {
        chunks.push(content);
        return;
      }
      if (!Array.isArray(content)) {
        return;
      }
      for (const item of content) {
        if (typeof item === 'string') {
          chunks.push(item);
        } else if (typeof item?.text === 'string') {
          chunks.push(item.text);
        }
      }
    }

    function buildGoogleContents(prompt) {
      return [
        {
          role: 'user',
          parts: [
            {
              text: extractChatCompletionsUserContent(prompt)
            }
          ]
        }
      ];
    }

    function buildGoogleThinkingConfig(reasoningEffort) {
      const effort = String(reasoningEffort || '').trim().toLowerCase();
      const levelMap = {
        none: 'minimal',
        minimal: 'minimal',
        low: 'low',
        medium: 'medium',
        high: 'high',
        xhigh: 'high'
      };
      return {
        thinkingLevel: levelMap[effort] || 'medium'
      };
    }

    function buildGoogleResponseSchema(legacy) {
      return {
        type: 'OBJECT',
        ...(legacy ? { additionalProperties: false } : {}),
        required: ['segments'],
        properties: {
          segments: {
            type: 'ARRAY',
            items: {
              type: 'OBJECT',
              ...(legacy ? { additionalProperties: false } : {}),
              properties: {
                id: { type: 'STRING' },
                text: { type: 'STRING' }
              },
              required: ['id', 'text']
            }
          }
        }
      };
    }

    function buildGoogleSystemInstruction(instructions) {
      return {
        parts: [
          {
            text: String(instructions || '')
          }
        ]
      };
    }

    async function resolveProviderPrefixCache(request, uncachedBody) {
      try {
        const { headers, timeoutMs } = request;
        const plan = getPrefixCacheRequest(request, uncachedBody);
        if (!plan) return null;
        const { kind, endpoint, body, ttlSeconds } = plan;
        const result = await chrome.runtime.sendMessage({
          type: MESSAGE_TYPES.PROVIDER_PREFIX_CACHE,
          payload: {
            action: 'resolve',
            kind,
            ttlSeconds,
            request: { endpoint, method: 'POST', body, headers, timeoutMs }
          }
        });
        if (!result?.ok) throw new Error(result?.error || 'Prefix cache request failed.');
        return result.name ? { kind, key: result.key, name: result.name } : null;
      } catch (error) {
        if (request.config.debugProcessLog) {
          console.warn('[LocalBlockTranslator] ' + request.provider.label + ' prefix cache unavailable:', getErrorMessage(error));
        }
        return null;
      }
    }

    function updateProviderPrefixCache(cache, action) {
      return chrome.runtime.sendMessage({
        type: MESSAGE_TYPES.PROVIDER_PREFIX_CACHE,
        payload: { ...cache, action }
      }).catch(() => {});
    }

    function buildNamedTranslationSchema(mode) {
      return {
        name: 'translation_segments_v1',
        ...(mode === 'named_json_schema' ? {} : { strict: mode !== 'best_effort_json_schema' }),
        schema: buildTranslationSchema()
      };
    }

    function buildTranslationSchema() {
      return {
        type: 'object',
        additionalProperties: false,
        required: ['segments'],
        properties: {
          segments: {
            type: 'array',
            items: {
              type: 'object',
              additionalProperties: false,
              properties: {
                id: { type: 'string' },
                text: { type: 'string' }
              },
              required: ['id', 'text']
            }
          }
        }
      };
    }

    async function postApiRequest(request, requestBody, signal) {
      const { config, endpoint, headers, timeoutMs } = request;
      if (config.debugRequestLog) {
        console.info('[LocalBlockTranslator] request body JSON:\n' + JSON.stringify(requestBody, null, 2));
      }

      const fetchOptions = {
        method: 'POST',
        headers,
        body: JSON.stringify(requestBody)
      };
      if (signal) {
        fetchOptions.signal = signal;
      }

      const response = await sendApiRequestViaBackground(endpoint, fetchOptions, timeoutMs);

      if (!response.ok) {
        const errText = await response.text().catch(() => '');
        const error = new Error(`API HTTP ${response.status}: ${errText.slice(0, 600)}`);
        error.apiStatus = response.status;
        const payload = await response.json().catch(() => null);
        const detail = payload?.error ?? payload;
        const message = typeof detail === 'string' ? detail : detail?.message ?? detail?.error_msg;
        if (typeof message === 'string') {
          const param = detail?.param ?? detail?.parameter;
          const field = typeof param === 'string' ? `parameter "${param}"` : null;
          error.apiDetail = [detail?.code, detail?.type, field, message].filter(Boolean).join(' ');
        }
        throw error;
      }

      if (config.debugResponseLog) {
        console.info('[LocalBlockTranslator] response body:\n' + await response.text());
      }
      return response;
    }

    async function sendApiRequestViaBackground(endpoint, fetchOptions, timeoutMs) {
      if (!chrome?.runtime?.sendMessage) {
        throw new Error('Extension background API proxy is unavailable.');
      }

      const signal = fetchOptions.signal;
      if (signal?.aborted) {
        throw new DOMException('The operation was aborted.', 'AbortError');
      }

      let abortHandler = null;
      const abortPromise = new Promise((_, reject) => {
        if (!signal) return;
        abortHandler = () => reject(new DOMException('The operation was aborted.', 'AbortError'));
        signal.addEventListener('abort', abortHandler, { once: true });
      });

      const requestPromise = chrome.runtime.sendMessage({
        type: MESSAGE_TYPES.API_REQUEST,
        payload: {
          endpoint,
          method: fetchOptions.method || 'POST',
          headers: fetchOptions.headers || {},
          body: fetchOptions.body,
          timeoutMs
        }
      });

      let proxyResult = null;
      try {
        proxyResult = await Promise.race(signal ? [requestPromise, abortPromise] : [requestPromise]);
      } finally {
        if (signal && abortHandler) {
          signal.removeEventListener('abort', abortHandler);
        }
      }

      if (!proxyResult?.ok) {
        throw new Error(proxyResult?.error || 'Extension background API proxy failed.');
      }

      return createProxyResponse(proxyResult.response);
    }

    function createProxyResponse(responsePayload) {
      const payload = responsePayload && typeof responsePayload === 'object' ? responsePayload : {};
      return {
        ok: Boolean(payload.ok),
        status: Number.isFinite(payload.status) ? payload.status : 0,
        statusText: typeof payload.statusText === 'string' ? payload.statusText : '',
        headers: payload.headers || {},
        async text() {
          return typeof payload.text === 'string' ? payload.text : '';
        },
        async json() {
          if (payload.json !== null && typeof payload.json !== 'undefined') {
            return payload.json;
          }
          const text = typeof payload.text === 'string' ? payload.text : '';
          return JSON.parse(text);
        }
      };
    }

    function getRequestTimeoutMs(config) {
      const timeoutSeconds = Number.isFinite(config.requestTimeoutSeconds) && config.requestTimeoutSeconds > 0
        ? config.requestTimeoutSeconds
        : 60;
      return timeoutSeconds * 1000;
    }

    function shouldRetryWithDifferentOutput(error, config, provider) {
      const autoFallbackEnabled =
        config.structuredOutputAutoFallback ?? DEFAULT_STRUCTURED_OUTPUT_AUTO_FALLBACK;
      if (!autoFallbackEnabled || !canRetryWithDifferentParameters(error)) return false;
      const message = getApiErrorDetail(error);
      const mentionsFormat = /json[ _-](?:schema|object|mode)|structured[ _-]output|output_config|response[ _]?(?:format|mime|(?:json[ _]?)?schema)|additionalProperties|结构化输出/i;
      const mentionsResponsesText = provider.format === 'responses' &&
        /\btext\b[^a-z0-9_]{1,16}\bformat\b|(?:argument|parameter|field|name)\b[^.]{0,18}['"`]+text['"`]+/i.test(message);
      return (mentionsFormat.test(message) || mentionsResponsesText) && isParameterRejection(message);
    }

    function getApiErrorDetail(error) {
      return error?.apiDetail || getErrorMessage(error);
    }

    function isParameterRejection(message) {
      const invalidParameter = /unknown|unrecognized|unexpected|unsupported|invalid|illegal|literal_error|input should be|extra_forbidden|required/i;
      const unsupportedValue = /not (?:supported|available|permitted|allowed|implemented|enabled|accepted)|does(?: not|n't) support|only support|不支持|仅支持|只支持|不允许|无效|未识别|未知字段/i;
      return invalidParameter.test(message) || unsupportedValue.test(message);
    }

    function isSchemaSpecificError(message) {
      return /\bschema\b|json[ _-]schema|response[ _]?(?:json[ _]?)?schema|additionalproperties/i.test(message);
    }

    function canRetryWithDifferentParameters(error) {
      return !error?.apiStatus || [400, 422].includes(error.apiStatus);
    }

    function shouldRetryWithoutCacheHints(error, provider) {
      if (!canRetryWithDifferentParameters(error)) return false;
      const message = getApiErrorDetail(error);
      const mentionsCacheControl = /prompt[ _-]?cache|cache[ _-]?control|x[ _-]session[ _-]id|缓存(?:参数|标记|键)/i.test(message);
      const rejectsQwenBlocks = isQwen(provider) &&
        /messages?\b[^\r\n]{0,80}\bcontent\b[^\r\n]{0,80}(?:must be|expected|should be)[^\r\n]{0,30}(?:string|字符串)/i.test(message);
      return rejectsQwenBlocks || (mentionsCacheControl && isParameterRejection(message));
    }

    function shouldRetryWithoutPrefixCache(error, cache) {
      if (error?.apiStatus && ![400, 403, 404, 410, 422].includes(error.apiStatus)) return false;
      const message = getApiErrorDetail(error);
      return message.includes(cache.name) ||
        /cached[ _-]?contents?|cache[ _-]?id|(?:prefix|context|explicit) cache|缓存\s*(?:ID|不存在|已过期)/i.test(message);
    }

    function isStalePrefixCache(error) {
      if (error?.apiStatus === 403) return false;
      const message = getApiErrorDetail(error);
      if (/unknown (?:field|name|parameter)|(?:not |un)supported|不支持/i.test(message)) return false;
      return error?.apiStatus === 410 || /expir(?:ed|ation)|\bstale\b|not[ _-]found|(?:does not|no longer) exist|invalid_id|不存在|已过期/i.test(message);
    }

    function shouldRetryWithoutGoogleThinking(error, requestBody, provider) {
      if (provider.format !== 'gemini') return false;
      if (!requestBody?.generationConfig?.thinkingConfig) return false;
      if (!canRetryWithDifferentParameters(error)) return false;
      const message = getApiErrorDetail(error);
      const mentionsThinking = /thinking[ _]?(?:config|level|budget)/i.test(message);
      return mentionsThinking && isParameterRejection(message);
    }

    function shouldRetryWithQwenStreaming(error, request) {
      if (!isQwen(request.provider) || request.headers['X-DashScope-SSE']) return false;
      if (!canRetryWithDifferentParameters(error)) return false;
      const message = getApiErrorDetail(error).toLowerCase();
      const needsStreaming = /(?:only supports?|requires?) (?:sse|stream(?:ing)?)|(?:sse|stream(?:ing)?) (?:is )?required/;
      const rejectsNonStreaming = /non[- ]?stream(?:ing)?[^.]{0,30}(?:not supported|unsupported)|does not support non[- ]?stream/;
      return needsStreaming.test(message) || rejectsNonStreaming.test(message);
    }

    function shouldRetryWithoutQwenThinking(error, provider, requestBody) {
      if (!isQwen(provider) || requestBody.parameters?.enable_thinking !== false) return false;
      if (!canRetryWithDifferentParameters(error)) return false;
      const message = getApiErrorDetail(error);
      return /enable_thinking/i.test(message) && /(?:restricted to|must be|only supports?)\s+true|(?:仅|只)支持\s*true/i.test(message);
    }

    function cloneWithoutStructuredOutput(requestBody) {
      const fallbackBody = { ...requestBody };
      delete fallbackBody.text;
      delete fallbackBody.response_format;
      delete fallbackBody.output_config;
      if (fallbackBody.parameters?.response_format) {
        fallbackBody.parameters = { ...fallbackBody.parameters };
        delete fallbackBody.parameters.response_format;
      }
      if (fallbackBody.generationConfig) {
        fallbackBody.generationConfig = { ...fallbackBody.generationConfig };
        delete fallbackBody.generationConfig.responseMimeType;
        delete fallbackBody.generationConfig.responseSchema;
        delete fallbackBody.generationConfig.responseJsonSchema;
        delete fallbackBody.generationConfig._responseJsonSchema;
      }
      return fallbackBody;
    }

    function cloneWithoutGoogleThinking(requestBody) {
      const fallbackBody = { ...requestBody };
      if (fallbackBody.generationConfig) {
        fallbackBody.generationConfig = { ...fallbackBody.generationConfig };
        delete fallbackBody.generationConfig.thinkingConfig;
      }
      return fallbackBody;
    }

    function isRetryableTranslationError(error) {
      if (isApiKeyMissingError(error)) return false;

      const statusCode = extractApiHttpStatus(error);
      if (statusCode !== null) {
        if ([400, 401, 403, 404].includes(statusCode)) return false;
        if (statusCode === 408 || statusCode === 429 || statusCode >= 500) return true;
      }
      if (error?.retryable === true) return true;

      if (error && typeof error === 'object' && error.name === 'AbortError') {
        return true;
      }

      const message = getErrorMessage(error).toLowerCase();
      if (!message) return false;

      if (message.includes('failed to fetch')) return true;
      if (message.includes('networkerror') || message.includes('network error')) return true;
      if (message.includes('timeout')) return true;

      return false;
    }

    function isApiKeyMissingError(error) {
      const message = getErrorMessage(error);
      return message.includes('CONFIG.apiKey is empty');
    }

    function extractApiHttpStatus(error) {
      if (Number.isInteger(error?.apiStatus)) return error.apiStatus;
      const message = getErrorMessage(error);
      const match = message.match(/api http\s+(\d{3})/i);
      if (!match) return null;
      const parsed = Number(match[1]);
      return Number.isInteger(parsed) ? parsed : null;
    }

    return {
      isRetryableTranslationError,
      resetRuntimeState,
      translate
    };
  }

  window.LocalBlockTranslatorApi = {
    createApiClient
  };
})();
