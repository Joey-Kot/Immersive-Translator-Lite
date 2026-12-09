// Copyright (C) 2026 Joey Kot <joey.kot.x@gmail.com>
//
// SPDX-License-Identifier: GPL-3.0-or-later

(function () {
  'use strict';

  const DEFAULT_PROVIDER = 'openai_responses';
  const PROVIDERS = [
    ['custom_openai_compatible', 'Custom / OpenAI-Compatible', 'chat'],
    ['openai_responses', 'OpenAI / Responses', 'responses'],
    ['openai_chat_completions', 'OpenAI / Chat Completions', 'chat'],
    ['azure_openai_responses', 'Azure OpenAI / Responses', 'responses', '/openai/v1', 'azure'],
    ['azure_openai_chat_completions', 'Azure OpenAI / Chat Completions', 'chat', '/openai/v1', 'azure'],
    ['anthropic_claude', 'Anthropic / Claude', 'anthropic', '/v1', 'anthropic', 'anthropic_schema'],
    ['google_gemini', 'Google / Gemini', 'gemini', '/v1beta', 'gemini', 'google_schema'],
    ['google_vertex_ai', 'Google / Vertex AI', 'gemini', '/v1', 'bearer', 'google_schema'],
    ['xai_grok_responses', 'xAI Grok / Responses', 'responses', '/v1', 'bearer', 'named_json_schema'],
    ['xai_grok_chat_completions', 'xAI Grok / Chat Completions', 'chat'],
    ['alibaba_qwen_text', 'Alibaba / Qwen Text', 'qwen_text', '/api/v1', 'bearer', 'qwen_schema'],
    ['alibaba_qwen_multimodal', 'Alibaba / Qwen Multimodal', 'qwen_multimodal', '/api/v1', 'bearer', 'qwen_schema'],
    ['moonshot_kimi_responses', 'Moonshot Kimi / Responses', 'responses', '/v1', 'bearer', 'json_object'],
    ['moonshot_kimi_chat_completions', 'Moonshot Kimi / Chat Completions', 'chat', '/v1', 'bearer', 'kimi_schema'],
    ['z_ai_glm', 'Z.AI / GLM', 'chat', '/api/paas/v4', 'bearer', 'json_object'],
    ['deepseek_responses', 'DeepSeek / Responses', 'responses', '', 'bearer', 'named_json_schema'],
    ['deepseek_chat_completions', 'DeepSeek / Chat Completions', 'chat', '', 'bearer', 'json_object'],
    ['volcengine_ark_chat_completions', 'Volcengine / Ark / Chat Completions', 'chat', '/api/v3'],
    ['volcengine_ark_responses', 'Volcengine / Ark / Responses', 'responses', '/api/v3'],
    ['baidu_qianfan', 'Baidu / Qianfan', 'chat', '/v2', 'bearer', 'raw_json_schema'],
    ['tencent_tokenhub', 'Tencent / TokenHub', 'chat', '/v1', 'bearer', 'named_json_schema'],
    ['minimax_chat_completion_v2', 'MiniMax / ChatCompletion V2', 'minimax', '/v1', 'bearer', 'minimax_schema'],
    ['mistral_ai_mistral', 'Mistral AI / Mistral', 'chat'],
    ['groq_cloud', 'Groq / Cloud', 'chat', '/openai/v1', 'bearer', 'best_effort_json_schema'],
    ['cohere_compatibility_api', 'Cohere / Compatibility API', 'chat', '/compatibility/v1', 'bearer', 'cohere_schema']
  ].map(([id, label, format, prefix = '/v1', auth = 'bearer', structured = 'json_schema']) =>
    Object.freeze({ id, label, format, prefix, auth, structured })
  );

  const PROVIDERS_BY_ID = new Map(PROVIDERS.map((provider) => [provider.id, provider]));
  const LEGACY_IDS = new Map([
    ['responses', 'openai_responses'],
    ['chat_completions', 'openai_chat_completions'],
    ['openai_compatible', 'custom_openai_compatible'],
    ['deepseek', 'deepseek_chat_completions'],
    ['qwen', 'alibaba_qwen_text'],
    ['google', 'google_gemini']
  ]);
  const LEGACY_IDS_BY_PROVIDER = new Map(
    [...LEGACY_IDS].map(([legacyId, id]) => [id, legacyId])
  );
  LEGACY_IDS_BY_PROVIDER.set('alibaba_qwen_multimodal', 'qwen');
  const ENDPOINT_SUFFIXES = {
    chat: '/chat/completions',
    responses: '/responses',
    anthropic: '/messages',
    qwen_text: '/services/aigc/text-generation/generation',
    qwen_multimodal: '/services/aigc/multimodal-generation/generation',
    minimax: '/text/chatcompletion_v2'
  };

  function isQwen(provider) {
    return provider.format === 'qwen_text' || provider.format === 'qwen_multimodal';
  }

  function normalizeProviderConfig(config) {
    const oldId = config.apiMode;
    if (LEGACY_IDS.has(oldId)) {
      config.apiMode = LEGACY_IDS.get(oldId);
      config.legacyApiRouting = true;
      if (oldId === 'qwen' && /\/multimodal-generation(?:\/|$)/i.test(getUrlPath(config.apiBaseUrl))) {
        config.apiMode = 'alibaba_qwen_multimodal';
      }
      if (oldId === 'openai_compatible') {
        config.outputFormat = 'none';
      }
    } else if (!PROVIDERS_BY_ID.has(oldId)) {
      config.apiMode = DEFAULT_PROVIDER;
      config.legacyApiRouting = false;
    } else {
      config.legacyApiRouting = config.legacyApiRouting === true && LEGACY_IDS_BY_PROVIDER.has(oldId);
    }
  }

  function getUrlPath(value) {
    try {
      return new URL(value).pathname;
    } catch {
      return '';
    }
  }

  function getProvider(id) {
    return PROVIDERS_BY_ID.get(id) || PROVIDERS_BY_ID.get(DEFAULT_PROVIDER);
  }

  function getRequestCacheProviderId(config) {
    if (config.legacyApiRouting) return LEGACY_IDS_BY_PROVIDER.get(config.apiMode) || config.apiMode;
    return config.apiMode;
  }

  function getLegacyGoogleSuffix(model) {
    const value = String(model || '').trim().replace(/^\/+/, '');
    const modelPath = value.startsWith('models/') ? value : `models/${value}`;
    return `/${modelPath}:generateContent`;
  }

  function buildEndpoint(config, { googleCache = false } = {}) {
    const provider = getProvider(config.apiMode);
    const rawBase = String(config.apiBaseUrl || '');
    const url = new URL(rawBase);
    if (!['http:', 'https:'].includes(url.protocol)) {
      throw new Error('API Base URL must use HTTP or HTTPS.');
    }

    if (config.legacyApiRouting) {
      if (isQwen(provider)) return rawBase.trim();
      const suffix = provider.format === 'gemini'
        ? (googleCache ? '/cachedContents' : getLegacyGoogleSuffix(config.model))
        : ENDPOINT_SUFFIXES[provider.format];
      return rawBase.replace(/\/$/, '') + suffix;
    }

    let path = url.pathname.replace(/\/+$/, '');
    if (provider.format === 'gemini') {
      path = path.replace(/\/models\/[^/]+(?::generateContent|:streamGenerateContent)?$/, '');
      if (
        provider.id === 'google_vertex_ai' &&
        !/\/v1\/projects\/[^/]+\/locations\/[^/]+\/publishers\/google$/.test(path)
      ) {
        throw new Error('Vertex AI Base URL must include /v1/projects/{project}/locations/{location}/publishers/google.');
      }
      path = path || provider.prefix;
      if (googleCache) {
        const parent = provider.id === 'google_vertex_ai' ? path.replace(/\/publishers\/google$/, '') : path;
        url.pathname = `${parent}/cachedContents`;
      } else {
        const model = String(config.model || '').trim().replace(/^models\//, '');
        if (!model || /[/?#]/.test(model)) throw new Error('Invalid Google model name.');
        url.pathname = `${path}/models/${encodeURIComponent(model)}:generateContent`;
      }
    } else {
      const suffix = ENDPOINT_SUFFIXES[provider.format];
      path = path || provider.prefix;
      url.pathname = path.endsWith(suffix) ? path : path + suffix;
    }
    return url.href;
  }

  function getLegacySyncRoute(config) {
    const apiMode = LEGACY_IDS_BY_PROVIDER.get(config.apiMode);
    if (!apiMode) return null;
    if (config.legacyApiRouting) return { apiMode, apiBaseUrl: config.apiBaseUrl };

    try {
      const provider = getProvider(config.apiMode);
      const endpoint = new URL(buildEndpoint(config));
      if (isQwen(provider)) return { apiMode, apiBaseUrl: endpoint.href };

      // Older clients append the suffix to the full base URL, including any query or fragment.
      if (endpoint.search || endpoint.hash) return null;
      const suffix = provider.format === 'gemini' ? getLegacyGoogleSuffix(config.model) : ENDPOINT_SUFFIXES[provider.format];
      const suffixPath = new URL(suffix, endpoint.origin).pathname;
      if (!endpoint.pathname.endsWith(suffixPath)) return null;
      endpoint.pathname = endpoint.pathname.slice(0, -suffixPath.length);
      return { apiMode, apiBaseUrl: endpoint.href.replace(/\/$/, '') };
    } catch {
      return null;
    }
  }

  function buildHeaders(config) {
    const provider = getProvider(config.apiMode);
    const headers = { 'Content-Type': 'application/json' };
    if (provider.auth === 'azure') {
      headers['api-key'] = config.apiKey;
    } else if (provider.auth === 'anthropic') {
      headers['x-api-key'] = config.apiKey;
      headers['anthropic-version'] = '2023-06-01';
    } else if (provider.auth === 'gemini') {
      headers['x-goog-api-key'] = config.apiKey;
    } else {
      headers.Authorization = `Bearer ${config.apiKey}`;
    }
    if (isQwen(provider) && !config.legacyApiRouting) {
      headers['X-DashScope-SSE'] = 'enable';
    }
    return headers;
  }

  window.LocalBlockTranslatorProviders = {
    PROVIDERS,
    DEFAULT_PROVIDER,
    getProvider,
    getRequestCacheProviderId,
    getLegacySyncRoute,
    isQwen,
    normalizeProviderConfig,
    buildEndpoint,
    buildHeaders
  };
})();
