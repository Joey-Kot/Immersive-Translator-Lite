// Copyright (C) 2026 Joey Kot <joey.kot.x@gmail.com>
// SPDX-License-Identifier: GPL-3.0-or-later

(function () {
  'use strict';

  const { buildEndpoint, isQwen } = window.LocalBlockTranslatorProviders;
  const { DEFAULT_TRANSLATION_CONFIG } = window.LocalBlockTranslatorSharedConfig;
  const OPENAI_CACHE_TTL = '30m';
  const OPENAI_CACHE_TTL_MS = 30 * 60 * 1000;
  const ROUTING_KEY_PROVIDERS = new Set([
    'openai_responses',
    'openai_chat_completions',
    'azure_openai_responses',
    'azure_openai_chat_completions',
    'xai_grok_responses',
    'xai_grok_chat_completions',
    'moonshot_kimi_responses',
    'moonshot_kimi_chat_completions',
    'volcengine_ark_chat_completions',
    'volcengine_ark_responses',
    'tencent_tokenhub',
    'mistral_ai_mistral'
  ]);
  // OpenAI's older models only accept extended retention for these documented IDs.
  const EXTENDED_OPENAI_MODELS = new Set([
    'gpt-5.5', 'gpt-5.5-pro', 'gpt-5.4', 'gpt-5.2', 'gpt-5.1-codex-max', 'gpt-5.1',
    'gpt-5.1-codex', 'gpt-5.1-codex-mini', 'gpt-5.1-chat-latest', 'gpt-5', 'gpt-5-codex', 'gpt-4.1'
  ]);

  function supportsPromptCacheKey(provider) {
    return ROUTING_KEY_PROVIDERS.has(provider.id);
  }

  function supportsOptionalPrefixCache(provider, model) {
    if (provider.auth === 'azure') return !isModernOpenAiModel(model);
    return ['anthropic_claude', 'google_vertex_ai', 'baidu_qianfan'].includes(provider.id) || isQwen(provider);
  }

  function supportsGooglePrefixCache(model) {
    // Gemini 4 uses implicit caching and does not support the cachedContents resource.
    return !/^gemini-4(?:[.-]|$)/i.test(String(model || '').trim().replace(/^\/?models\//, ''));
  }

  function isModernOpenAiModel(model) {
    const match = String(model || '').trim().match(/^gpt-(\d+)(?:\.(\d+))?(?:-|$)/i);
    if (!match) return false;
    const major = Number(match[1]);
    return major > 5 || (major === 5 && Number(match[2]) >= 6);
  }

  function supportsPromptCachePrewarm(provider, model) {
    return provider.id === 'openai_responses' && isModernOpenAiModel(model);
  }

  function withPromptCacheHints(body, provider, config, placeholderRules) {
    if (supportsPromptCacheKey(provider)) {
      const keyField = placeholderRules ? 'promptCacheKeyPlaceholder' : 'promptCacheKey';
      const fallback = DEFAULT_TRANSLATION_CONFIG[keyField];
      const candidate = String(config[keyField] || '').trim();
      const cached = { ...body, prompt_cache_key: candidate || fallback };

      const isOpenAi = provider.id.startsWith('openai_') || provider.auth === 'azure';
      if (!isOpenAi) return cached;
      const azureOverride = provider.auth === 'azure' && config.providerPrefixCacheEnabled === true;
      if (isModernOpenAiModel(config.model) || azureOverride) {
        const field = provider.format === 'responses' ? 'input' : 'messages';
        const [prefix, ...dynamic] = body[field];
        if (!['system', 'developer'].includes(prefix?.role) || typeof prefix.content !== 'string') return cached;
        const type = provider.format === 'responses' ? 'input_text' : 'text';
        cached[field] = [
          { ...prefix, content: [{ type, text: prefix.content, prompt_cache_breakpoint: { mode: 'explicit' } }] },
          ...dynamic
        ];
        cached.prompt_cache_options = { mode: 'explicit', ttl: OPENAI_CACHE_TTL };
      } else if (provider.auth !== 'azure') {
        const model = String(config.model || '').trim().toLowerCase().replace(/-\d{4}-\d{2}-\d{2}$/, '');
        if (EXTENDED_OPENAI_MODELS.has(model)) cached.prompt_cache_retention = '24h';
      }
      return cached;
    }

    if (config.providerPrefixCacheEnabled !== true) return body;
    if (provider.id === 'anthropic_claude' && typeof body.system === 'string' && body.system.trim()) {
      return { ...body, system: [{ type: 'text', text: body.system, cache_control: { type: 'ephemeral' } }] };
    }
    if (isQwen(provider)) {
      const [prefix, ...messages] = body.input.messages;
      if (prefix?.role !== 'system') return body;
      const text = typeof prefix.content === 'string' ? prefix.content : prefix.content?.[0]?.text;
      if (typeof text !== 'string' || !text.trim()) return body;
      const marker = { ...prefix, content: [{ type: 'text', text, cache_control: { type: 'ephemeral' } }] };
      const dynamic = messages.map((message) => typeof message.content === 'string'
        ? { ...message, content: [{ text: message.content }] }
        : message);
      return { ...body, input: { ...body.input, messages: [marker, ...dynamic] } };
    }
    return body;
  }

  function withoutPromptCacheHints(body, uncachedBody) {
    const result = { ...body };
    delete result.prompt_cache_key;
    delete result.prompt_cache_retention;
    delete result.prompt_cache_options;
    for (const field of ['input', 'messages', 'system']) {
      if (Object.hasOwn(uncachedBody, field)) result[field] = uncachedBody[field];
    }
    return result;
  }

  function getCacheUsage(usage) {
    const promptDetails = usage?.prompt_tokens_details;
    const inputDetails = usage?.input_tokens_details;
    const read = [
      usage?.cachedContentTokenCount,
      usage?.cache_read_input_tokens,
      usage?.prompt_cache_hit_tokens,
      inputDetails?.cached_tokens,
      promptDetails?.cached_tokens,
      usage?.cached_tokens
    ].find(isTokenCount);
    const written = [
      usage?.cache_creation_input_tokens,
      inputDetails?.cache_write_tokens,
      promptDetails?.cache_write_tokens,
      inputDetails?.cache_creation_input_tokens,
      promptDetails?.cache_creation_input_tokens,
      usage?.cache_write_tokens
    ].find(isTokenCount);
    return { read, written };
  }

  function isTokenCount(value) {
    return Number.isInteger(value) && value >= 0;
  }

  function getPrefixCacheRequest(request, body) {
    const { config, provider } = request;
    const isVertex = provider.id === 'google_vertex_ai';
    const isGemini = provider.id === 'google_gemini';
    const isQianfan = provider.id === 'baidu_qianfan';
    if (isGemini ? config.googleCacheEnabled === false : config.providerPrefixCacheEnabled !== true) return null;
    const retention = String(config.promptCacheRetention || '').trim();
    const shortLifetime = retention === 'in_memory';
    let ttlSeconds = shortLifetime ? 3600 : 24 * 60 * 60;

    if (isQianfan) {
      const prefix = body.messages[0];
      if (prefix?.role !== 'system' || !prefix.content) return null;
      const url = new URL(request.endpoint);
      url.pathname = url.pathname.replace(/\/chat\/completions$/, '/caching');
      return {
        kind: 'qianfan',
        endpoint: url.href,
        ttlSeconds,
        body: { model: config.model, messages: [prefix], mode: 'common_prefix', ttl: ttlSeconds }
      };
    }

    if ((!isGemini && !isVertex) || !supportsGooglePrefixCache(config.model) || !body.systemInstruction?.parts[0]?.text) {
      return null;
    }
    // Preserve custom lifetimes in older Gemini configurations.
    const customLifetime = isGemini && retention.match(/^(\d+(?:\.\d+)?)(h|s)$/i);
    if (customLifetime) {
      ttlSeconds = Math.max(1, Math.round(Number(customLifetime[1]) * (customLifetime[2].toLowerCase() === 'h' ? 3600 : 1)));
    }
    const model = String(config.model || '').trim().replace(/^\/+/, '').replace(/^models\//, '');
    const modelPath = isVertex
      ? new URL(request.endpoint).pathname.match(/(projects\/[^/]+\/locations\/[^/]+\/publishers\/google\/models\/[^/]+):generateContent$/)?.[1]
      : `models/${model}`;
    if (!modelPath) return null;
    return {
      kind: isVertex ? 'vertex' : 'gemini',
      endpoint: buildEndpoint(config, { googleCache: true }),
      ttlSeconds,
      body: {
        model: modelPath,
        systemInstruction: body.systemInstruction,
        ...(!shortLifetime || isVertex ? { ttl: `${ttlSeconds}s` } : {})
      }
    };
  }

  function withPrefixCache(body, kind, name) {
    if (kind === 'qianfan') return { ...body, cache_id: name, messages: body.messages.slice(1) };
    const result = { ...body, cachedContent: name };
    delete result.systemInstruction;
    return result;
  }

  function withoutPrefixCache(body, uncachedBody, kind) {
    const result = { ...body };
    if (kind === 'qianfan') {
      delete result.cache_id;
      result.messages = uncachedBody.messages;
    } else {
      delete result.cachedContent;
      result.systemInstruction = uncachedBody.systemInstruction;
    }
    return result;
  }

  window.LocalBlockTranslatorProviderCache = {
    OPENAI_CACHE_TTL_MS,
    supportsPromptCacheKey,
    supportsOptionalPrefixCache,
    supportsGooglePrefixCache,
    supportsPromptCachePrewarm,
    withPromptCacheHints,
    withoutPromptCacheHints,
    getCacheUsage,
    getPrefixCacheRequest,
    withPrefixCache,
    withoutPrefixCache
  };
})();
