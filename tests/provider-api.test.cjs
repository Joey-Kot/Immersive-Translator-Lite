// SPDX-License-Identifier: GPL-3.0-or-later

const assert = require('node:assert/strict');
const { webcrypto } = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { test } = require('node:test');
const vm = require('node:vm');

const extension = path.join(__dirname, '..', 'Immersive-Translator-Lite');
const manifest = JSON.parse(fs.readFileSync(path.join(extension, 'manifest.json'), 'utf8'));
const files = manifest.content_scripts[0].js;
const scripts = files.slice(0, files.indexOf('content-api.js') + 1).map((file) =>
  new vm.Script(fs.readFileSync(path.join(extension, file), 'utf8'), { filename: file })
);
const segments = [{ id: 'p1', text: '你好' }];
const translation = JSON.stringify({ segments });

function setUp(reply = replyForEndpoint, { worker, logs } = {}) {
  const requests = [];
  const context = vm.createContext({
    window: {},
    URL,
    AbortController,
    DOMException,
    setTimeout,
    clearTimeout,
    console: logs ? {
      ...console,
      info: (...args) => logs.push(args.join(' ')),
      warn: (...args) => logs.push(args.join(' '))
    } : console,
    chrome: {
      runtime: {
        async sendMessage({ type, payload }) {
          if (type === 'PROVIDER_PREFIX_CACHE' && worker) return worker.sendMessage({ type, payload });
          assert.equal(type, 'API_REQUEST');
          const request = { ...payload, body: JSON.parse(payload.body), headers: { ...payload.headers } };
          requests.push(request);
          return { ok: true, response: await reply(request, requests.length) };
        }
      }
    }
  });
  for (const script of scripts) script.runInContext(context);
  const globals = context.window;
  const configClient = globals.LocalBlockTranslatorConfig.createConfigClient();
  const apiClient = globals.LocalBlockTranslatorApi.createApiClient({
    config: configClient.config,
    getErrorMessage: (error) => error.message,
    notify: () => {}
  });
  return {
    requests,
    config: configClient.config,
    createSyncSettings: globals.LocalBlockTranslatorSharedConfig.createSyncSettings,
    applySettingsPayload: configClient.applySettingsPayload,
    providers: globals.LocalBlockTranslatorProviders,
    response: globals.LocalBlockTranslatorProviderResponse,
    translate: (
      prompt = '[{"id":"p1","text":"Hello"}]',
      instructions = 'Return a JSON translation.',
      options
    ) => apiClient.translate(prompt, instructions, options),
    load(settings) {
      return configClient.applySettingsPayload({
        translationConfig: { apiKey: 'fixture-key', model: 'fixture-model', googleCacheEnabled: false, ...settings }
      });
    }
  };
}

function setUpPrefixCacheWorker(reply) {
  const requests = [];
  const records = new Map();
  let now = Date.now();
  let handler;
  const context = vm.createContext({
    URL,
    AbortController,
    TextEncoder,
    crypto: webcrypto,
    setTimeout,
    clearTimeout,
    console,
    Date: class extends Date {
      static now() {
        return now;
      }
    },
    async fetch(endpoint, options) {
      const request = { endpoint, headers: { ...options.headers }, body: JSON.parse(options.body) };
      requests.push(request);
      const result = await reply(request, requests.length);
      return new Response(result.text, { status: result.status });
    },
    chrome: {
      action: { onClicked: { addListener() {} } },
      runtime: {
        onMessage: { addListener(listener) { handler = listener; } }
      },
      storage: {
        local: {
          async get(key) { return { [key]: records.get(key) }; },
          async set(values) {
            for (const [key, value] of Object.entries(values)) records.set(key, structuredClone(value));
          },
          async remove(key) { records.delete(key); }
        }
      }
    }
  });
  vm.runInContext(fs.readFileSync(path.join(extension, 'background.js'), 'utf8'), context);
  return {
    requests,
    records,
    advance(ms) { now += ms; },
    sendMessage(message) {
      return new Promise((resolve) => assert.equal(handler(message, {}, resolve), true));
    }
  };
}

function json(root, status = 200) {
  return { ok: status < 400, status, text: JSON.stringify(root) };
}

function sse(...frames) {
  return {
    ok: true,
    status: 200,
    text: frames.map((frame) => `data: ${frame === '[DONE]' ? frame : JSON.stringify(frame)}\r\n\r\n`).join('')
  };
}

function chatReply() {
  return json({ choices: [{ message: { content: translation }, finish_reason: 'stop' }] });
}

function replyForEndpoint(request) {
  if (request.endpoint.endsWith(':generateContent')) {
    return json({ candidates: [{ content: { parts: [{ text: translation }] }, finishReason: 'STOP' }] });
  }
  if (request.endpoint.endsWith('/messages')) return json({ content: [{ type: 'text', text: translation }] });
  if (request.endpoint.endsWith('/responses')) return json({ output_text: translation });
  if (request.endpoint.endsWith('/generation')) {
    return json({ output: { choices: [{ message: { content: [{ text: translation }] }, finish_reason: 'stop' }] } });
  }
  return chatReply();
}

test('legacy provider IDs and effective URLs survive saving and loading the new config', () => {
  const app = setUp();
  const cases = [
    ['responses', 'openai_responses', 'https://proxy.invalid', '/responses'],
    ['chat_completions', 'openai_chat_completions', 'https://proxy.invalid/route/', '/route/chat/completions'],
    ['openai_compatible', 'custom_openai_compatible', 'https://proxy.invalid/relay', '/relay/chat/completions'],
    ['deepseek', 'deepseek_chat_completions', 'https://proxy.invalid/v1', '/v1/chat/completions'],
    ['google', 'google_gemini', 'https://proxy.invalid', '/models/fixture-model:generateContent'],
    ['qwen', 'alibaba_qwen_text', 'https://proxy.invalid/rpc/?route=text', '/rpc/?route=text'],
    ['qwen', 'alibaba_qwen_multimodal', 'https://proxy.invalid/multimodal-generation/generation?region=cn',
      '/multimodal-generation/generation?region=cn']
  ];
  for (const [apiMode, id, apiBaseUrl, suffix] of cases) {
    const settings = app.load({ apiMode, apiBaseUrl });
    const first = settings.translationConfig;
    assert.equal(first.apiMode, id);
    assert.equal(first.legacyApiRouting, true);
    assert.equal(first.apiBaseUrl, apiBaseUrl);
    const saved = JSON.parse(JSON.stringify(app.createSyncSettings(settings)));
    assert.equal(saved.translationConfig.apiMode, apiMode);
    assert.equal(saved.translationConfig.apiBaseUrl, apiBaseUrl);
    assert.equal(saved.translationConfig.responseInstructions, undefined);
    app.applySettingsPayload(saved);
    assert.equal(app.config.apiMode, id);
    assert.equal(app.providers.buildEndpoint(app.config), 'https://proxy.invalid' + suffix);
    assert.equal(app.providers.getRequestCacheProviderId(app.config), apiMode);
  }
});

test('sync projects standard endpoints for older clients while retaining the configured URL and Provider', () => {
  const app = setUp();
  const base = 'https://proxy.invalid';
  const legacyRoutes = [
    ['openai_responses', base, 'responses', base + '/v1'],
    ['custom_openai_compatible', base + '/v1/chat/completions', 'openai_compatible', base + '/v1'],
    ['google_gemini', base + '/v1beta/models/fixture-model:generateContent', 'google', base + '/v1beta'],
    ['alibaba_qwen_multimodal', base + '?region=cn', 'qwen',
      base + '/api/v1/services/aigc/multimodal-generation/generation?region=cn']
  ];
  for (const [apiMode, apiBaseUrl, legacyMode, legacyUrl] of legacyRoutes) {
    const settings = app.load({ apiMode, apiBaseUrl });
    const endpoint = app.providers.buildEndpoint(app.config);
    const stored = app.createSyncSettings(settings);
    assert.equal(stored.enabled, true);
    assert.equal(stored.translationConfig.apiMode, legacyMode);
    assert.equal(stored.translationConfig.apiBaseUrl, legacyUrl);
    const restored = app.applySettingsPayload(stored);
    assert.equal(restored.translationConfig.apiMode, apiMode);
    assert.equal(restored.translationConfig.apiBaseUrl, apiBaseUrl);
    assert.equal(restored.translationConfig.legacyApiRouting, false);
    assert.equal(app.providers.buildEndpoint(app.config), endpoint);
  }

  for (const [apiMode, apiBaseUrl] of [
    ['anthropic_claude', base],
    ['openai_responses', base + '/v1?token=fixture']
  ]) {
    const stored = app.createSyncSettings(app.load({ apiMode, apiBaseUrl }));
    assert.equal(stored.enabled, false);
    const restored = app.applySettingsPayload(stored);
    assert.equal(restored.enabled, true);
    assert.equal(restored.translationConfig.apiMode, apiMode);
    assert.equal(restored.translationConfig.apiBaseUrl, apiBaseUrl);
  }
});

test('legacy custom and Qwen requests preserve the proxy URL, auth and body conventions', async () => {
  const app = setUp((request) => request.endpoint.includes('/qwen/')
    ? json({ output: { choices: [{ message: { content: [{ text: translation }] } }] } })
    : chatReply());
  app.load({ apiMode: 'openai_compatible', apiBaseUrl: 'https://proxy.invalid', outputFormat: 'json_schema' });
  assert.equal(await app.translate(), translation);
  assert.equal(app.requests[0].endpoint, 'https://proxy.invalid/chat/completions');
  assert.equal(app.requests[0].body.response_format, undefined);
  assert.equal(app.requests[0].headers.Authorization, 'Bearer fixture-key');

  const apiBaseUrl = 'https://proxy.invalid/qwen/?vendor=dashscope';
  app.load({ apiMode: 'qwen', apiBaseUrl });
  assert.equal(await app.translate(), translation);
  const request = app.requests[1];
  assert.equal(request.endpoint, apiBaseUrl);
  assert.equal(request.headers['X-DashScope-SSE'], undefined);
  assert.equal(request.body.parameters.incremental_output, undefined);
  assert.equal(request.body.parameters.max_completion_tokens, 128000);
  assert.equal(request.body.parameters.temperature, 0);
  assert.equal(request.body.parameters.response_format.type, 'json_object');
  assert.equal(typeof request.body.input.messages[1].content, 'string');
});

test('explicit generation values are sent even at the previous defaults and null uses automatic values', async () => {
  const app = setUp();
  const cases = [
    ['anthropic_claude', (body) => body, 'max_tokens', 4096],
    ['mistral_ai_mistral', (body) => body, 'max_tokens'],
    ['openai_responses', (body) => body, 'max_output_tokens'],
    ['google_gemini', (body) => body.generationConfig, 'maxOutputTokens'],
    ['qwen', (body) => body.parameters, 'max_completion_tokens']
  ];
  for (const [apiMode, generation, limitField, automaticLimit] of cases) {
    const apiBaseUrl = 'https://fixture.invalid' + (apiMode === 'qwen' ? '/generation' : '');
    app.load({ apiMode, apiBaseUrl, temperature: 0, maxOutputTokens: 128000 });
    await app.translate();
    const explicit = generation(app.requests.at(-1).body);
    assert.equal(explicit.temperature, 0, apiMode);
    assert.equal(explicit[limitField], 128000, apiMode);

    app.load({ apiMode, apiBaseUrl, temperature: null, maxOutputTokens: null });
    await app.translate();
    const automatic = generation(app.requests.at(-1).body);
    assert.equal(automatic.temperature, undefined, apiMode);
    assert.equal(automatic[limitField], automaticLimit, apiMode);
  }
});

test('DashScope uses the output limit field supported by the model and preserves the legacy field', async () => {
  const app = setUp();
  const apiBaseUrl = 'https://fixture.invalid/api/v1/services/aigc/text-generation/generation';
  const cases = [
    ['alibaba_qwen_text', 'qwen-plus', 'max_tokens'],
    ['alibaba_qwen_multimodal', 'qwen3-vl-plus', 'max_tokens'],
    ['alibaba_qwen_multimodal', 'qwen3.6-max', 'max_tokens'],
    ['alibaba_qwen_multimodal', 'qwen3.5-plus', 'max_completion_tokens'],
    ['alibaba_qwen_multimodal', 'qwen3.7-max-2026-06-08', 'max_completion_tokens'],
    ['alibaba_qwen_multimodal', 'qwen4-max', 'max_completion_tokens'],
    ['alibaba_qwen_text', 'deepseek-v4.1-flash', 'max_completion_tokens'],
    ['qwen', 'qwen-plus', 'max_completion_tokens']
  ];
  for (const [apiMode, model, field] of cases) {
    const base = apiMode === 'alibaba_qwen_multimodal' ? 'https://fixture.invalid' : apiBaseUrl;
    app.load({ apiMode, apiBaseUrl: base, model, maxOutputTokens: 2048 });
    await app.translate();
    const params = app.requests.at(-1).body.parameters;
    assert.equal(params[field], 2048, model);
    const otherField = field === 'max_tokens' ? 'max_completion_tokens' : 'max_tokens';
    assert.equal(params[otherField], undefined, model);
  }
});

test('new providers apply their endpoint, auth and structured format conventions', async () => {
  const app = setUp(replyForEndpoint);
  const cases = [
    ['azure_openai_responses', '/', '/openai/v1/responses', 'api-key', (body) => body.text.format.schema],
    ['azure_openai_chat_completions', '/openai/v1/chat/completions', '/openai/v1/chat/completions', 'api-key',
      (body) => body.response_format.json_schema.schema],
    ['anthropic_claude', '/', '/v1/messages', 'x-api-key', (body) => body.output_config.format.schema],
    ['google_gemini', '/', '/v1beta/models/fixture-model:generateContent', 'x-goog-api-key',
      (body) => body.generationConfig.responseJsonSchema],
    ['google_vertex_ai', '/relay/v1/projects/demo/locations/global/publishers/google',
      '/relay/v1/projects/demo/locations/global/publishers/google/models/fixture-model:generateContent',
      'Authorization', (body) => body.generationConfig.responseJsonSchema],
    ['cohere_compatibility_api', '/', '/compatibility/v1/chat/completions', 'Authorization',
      (body) => body.response_format.schema]
  ];
  for (const [apiMode, basePath, endpointPath, header, schema] of cases) {
    app.load({ apiMode, apiBaseUrl: 'https://fixture.invalid' + basePath });
    assert.equal(await app.translate(), translation);
    const request = app.requests.at(-1);
    assert.equal(request.endpoint, 'https://fixture.invalid' + endpointPath);
    assert.equal(request.headers[header], header === 'Authorization' ? 'Bearer fixture-key' : 'fixture-key');
    assert.deepEqual(schema(request.body).required, ['segments']);
  }

  app.load({ apiMode: 'alibaba_qwen_multimodal', apiBaseUrl: 'https://fixture.invalid' });
  assert.equal(await app.translate(), translation);
  const qwen = app.requests.at(-1);
  assert.equal(qwen.endpoint, 'https://fixture.invalid/api/v1/services/aigc/multimodal-generation/generation');
  assert.equal(qwen.headers['X-DashScope-SSE'], 'enable');
  assert.equal(qwen.body.parameters.incremental_output, true);
  assert.equal(qwen.body.parameters.response_format.type, 'json_object');
  assert.deepEqual(qwen.body.input.messages[1].content, [{ text: '[{"id":"p1","text":"Hello"}]' }]);
});

test('all 25 Providers send the expected JSON output contract', async (t) => {
  const schema = {
    type: 'object',
    additionalProperties: false,
    required: ['segments'],
    properties: {
      segments: {
        type: 'array',
        items: {
          type: 'object',
          additionalProperties: false,
          required: ['id', 'text'],
          properties: { id: { type: 'string' }, text: { type: 'string' } }
        }
      }
    }
  };
  const namedSchema = { name: 'translation_segments_v1', schema };
  const jsonObject = { type: 'json_object' };
  const strictChat = { type: 'json_schema', json_schema: { ...namedSchema, strict: true } };
  const expected = {
    chatStrict: ['chat', strictChat],
    chatNamed: ['chat', { type: 'json_schema', json_schema: namedSchema }],
    chatBestEffort: ['chat', { type: 'json_schema', json_schema: { ...namedSchema, strict: false } }],
    chatRaw: ['chat', { type: 'json_schema', json_schema: schema }],
    chatObject: ['chat', jsonObject],
    responsesStrict: ['responses', { type: 'json_schema', ...namedSchema, strict: true }],
    responsesNamed: ['responses', { type: 'json_schema', ...namedSchema }],
    responsesObject: ['responses', jsonObject],
    anthropic: ['anthropic', { type: 'json_schema', schema }],
    google: ['google', { responseMimeType: 'application/json', responseJsonSchema: schema }],
    qwenObject: ['qwen', jsonObject],
    qwenStrict: ['qwen', strictChat],
    cohere: ['chat', { type: 'json_object', schema }]
  };
  const cases = [
    ['custom_openai_compatible', 'chatStrict'],
    ['openai_responses', 'responsesStrict'],
    ['openai_chat_completions', 'chatStrict'],
    ['azure_openai_responses', 'responsesStrict'],
    ['azure_openai_chat_completions', 'chatStrict'],
    ['anthropic_claude', 'anthropic'],
    ['google_gemini', 'google'],
    ['google_vertex_ai', 'google'],
    ['xai_grok_responses', 'responsesNamed'],
    ['xai_grok_chat_completions', 'chatStrict'],
    ['alibaba_qwen_text', 'qwenObject', 'qwen-turbo'],
    ['alibaba_qwen_multimodal', 'qwenStrict', 'qwen4-max'],
    ['moonshot_kimi_responses', 'responsesObject', 'kimi-k3.1-pro'],
    ['moonshot_kimi_chat_completions', 'chatStrict', 'kimi-k3.1-pro-highspeed'],
    ['z_ai_glm', 'chatObject'],
    ['deepseek_responses', 'responsesNamed'],
    ['deepseek_chat_completions', 'chatObject'],
    ['volcengine_ark_chat_completions', 'chatStrict'],
    ['volcengine_ark_responses', 'responsesStrict'],
    ['baidu_qianfan', 'chatRaw'],
    ['tencent_tokenhub', 'chatNamed'],
    ['minimax_chat_completion_v2', 'chatNamed', 'MiniMax-Text-01'],
    ['mistral_ai_mistral', 'chatStrict'],
    ['groq_cloud', 'chatBestEffort'],
    ['cohere_compatibility_api', 'cohere']
  ];
  const { providers } = setUp();
  assert.deepEqual(cases.map(([id]) => id), Array.from(providers.PROVIDERS, ({ id }) => id));
  for (const [apiMode, kind, model = 'fixture-model'] of cases) {
    await t.test(apiMode, async () => {
      const [field, value] = expected[kind];
      const app = setUp((request) => {
        const { body } = request;
        const generation = body.generationConfig;
        const fields = {
          chat: body.response_format,
          responses: body.text?.format,
          anthropic: body.output_config?.format,
          qwen: body.parameters?.response_format,
          google: generation && {
            responseMimeType: generation.responseMimeType,
            responseJsonSchema: generation.responseJsonSchema
          }
        };
        assert.deepEqual(Object.keys(fields).filter((name) => fields[name] !== undefined), [field]);
        assert.deepEqual(fields[field], value);
        if (generation) assert.equal(generation.responseSchema, undefined);
        return replyForEndpoint(request);
      });
      const publisher = '/v1/projects/demo/locations/global/publishers/google';
      const apiBaseUrl = 'https://fixture.invalid' + (apiMode === 'google_vertex_ai' ? publisher : '');
      app.load({ apiMode, apiBaseUrl, model });
      const output = app.response.parseTranslationResponse(await app.translate());
      assert.equal(app.response.validateTranslationResult(segments, output)[0].text, segments[0].text);
      assert.equal(app.requests.length, 1);
    });
  }
});

test('Kimi Chat and MiniMax V2 use the mode documented for the selected model', async () => {
  const app = setUp(replyForEndpoint);
  const apiBaseUrl = 'https://fixture.invalid';
  app.load({ apiMode: 'moonshot_kimi_chat_completions', apiBaseUrl, model: 'moonshot-v1-8k' });
  assert.equal(await app.translate(), translation);
  assert.deepEqual(app.requests.at(-1).body.response_format, { type: 'json_object' });
  app.load({ apiMode: 'minimax_chat_completion_v2', apiBaseUrl, model: 'MiniMax-M4' });
  assert.equal(await app.translate(), translation);
  assert.equal(app.requests.at(-1).body.response_format, undefined);
});

test('Groq requests strict Schema for the documented GPT-OSS models', async () => {
  const app = setUp(replyForEndpoint);
  for (const model of ['openai/gpt-oss-20b', 'openai/gpt-oss-120b']) {
    app.load({ apiMode: 'groq_cloud', apiBaseUrl: 'https://fixture.invalid', model });
    assert.equal(await app.translate(), translation);
    assert.equal(app.requests.at(-1).body.response_format.json_schema.strict, true);
  }
});

test('complete SSE is assembled across protocols, including cumulative legacy Qwen events', async () => {
  const part = translation.slice(0, 20);
  const rest = translation.slice(20);
  const chatFrames = [
    { choices: [{ index: 0, delta: { reasoning_content: 'reason', content: part } }] },
    { choices: [{ index: 0, delta: { content: rest }, finish_reason: 'stop' }] },
    '[DONE]'
  ];
  const fixtures = [
    ['openai_chat_completions', chatFrames],
    ['minimax_chat_completion_v2', chatFrames],
    ['openai_responses', [
      { type: 'response.output_text.delta', delta: part },
      { type: 'response.output_text.delta', delta: rest },
      { type: 'response.completed', response: { status: 'completed' } }
    ]],
    ['anthropic_claude', [
      { type: 'content_block_delta', delta: { type: 'text_delta', text: part } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: rest } },
      { type: 'message_stop' }
    ]],
    ['google_gemini', [
      { candidates: [{ content: { parts: [{ text: 'thought', thought: true }, { text: part }] } }] },
      { candidates: [{ content: { parts: [{ text: rest }] }, finishReason: 'STOP' }] }
    ]],
    ['alibaba_qwen_multimodal', [
      { output: { choices: [{ message: { content: [{ text: part }] }, finish_reason: 'null' }] } },
      { output: { choices: [{ message: { content: [{ text: rest }] }, finish_reason: 'stop' }] } }
    ]],
    ['qwen', [
      { output: { text: part, finish_reason: 'null' } },
      { output: { text: translation, finish_reason: 'stop' } }
    ]]
  ];
  for (const [apiMode, frames] of fixtures) {
    const app = setUp(() => sse(...frames));
    app.load({ apiMode, apiBaseUrl: 'https://fixture.invalid' });
    const output = await app.translate();
    assert.equal(output, translation, apiMode);
    assert.equal(app.response.validateTranslationResult(segments, app.response.parseTranslationResponse(output))[0].id, 'p1');
  }
});

test('a prematurely closed SSE stream does not deliver text, even if its JSON is complete', async () => {
  const app = setUp(() => sse({ choices: [{ delta: { content: translation } }] }));
  app.load({ apiMode: 'openai_chat_completions', apiBaseUrl: 'https://fixture.invalid' });
  await assert.rejects(app.translate(), /stream ended before completion/);
});

test('structured output retries once on an SSE parameter error and falls back to prompt JSON', async () => {
  const app = setUp((request, attempt) => attempt === 1
    ? sse({ type: 'error', error: { type: 'invalid_request_error', message: 'output_config is not supported' } })
    : json({ content: [{ type: 'text', text: translation }] }));
  app.load({ apiMode: 'anthropic_claude', apiBaseUrl: 'https://fixture.invalid' });
  assert.equal(await app.translate(), translation);
  assert.equal(app.requests.length, 2);
  assert.equal(app.requests[0].body.output_config.format.type, 'json_schema');
  assert.equal(app.requests[1].body.output_config, undefined);
  assert.equal(app.requests[0].body.system, app.requests[1].body.system);
});

test('a legacy Qwen proxy that requires streaming retries at the same complete URL', async () => {
  const apiBaseUrl = 'https://proxy.invalid/special/dash?key=fixture';
  const first = translation.slice(0, 23);
  const rest = translation.slice(first.length);
  for (const chunks of [[first, translation], [first, rest]]) {
    const app = setUp((_, attempt) => attempt === 1
      ? json({ code: 'InvalidParameter', message: 'This model only supports streaming output.' }, 400)
      : sse(
        ...chunks.map((text) => ({ output: { text, finish_reason: 'null' } })),
        { output: { text: '', finish_reason: 'stop' } }
      ));
    app.load({ apiMode: 'qwen', apiBaseUrl });
    assert.equal(await app.translate(), translation);
    assert.deepEqual(app.requests.map((request) => request.endpoint), [apiBaseUrl, apiBaseUrl]);
    assert.equal(app.requests[0].headers['X-DashScope-SSE'], undefined);
    assert.equal(app.requests[1].headers['X-DashScope-SSE'], 'enable');
    assert.equal(app.requests[1].body.parameters.incremental_output, true);
  }
});

test('legacy DeepSeek retries without its explicit text format when the proxy rejects it', async () => {
  const apiBaseUrl = 'https://proxy.invalid/relay';
  for (const structuredOutputAutoFallback of [true, false]) {
    const app = setUp(({ body }) => body.response_format
      ? json({ error: { message: "Unknown parameter: 'response_format'." } }, 400)
      : chatReply());
    app.load({ apiMode: 'deepseek', apiBaseUrl, outputFormat: 'none', structuredOutputAutoFallback });
    if (structuredOutputAutoFallback) {
      assert.equal(await app.translate(), translation);
      assert.deepEqual(app.requests.map(({ body }) => body.response_format?.type), ['text', undefined]);
    } else {
      await assert.rejects(app.translate(), /Unknown parameter/);
      assert.equal(app.requests.length, 1);
    }
    assert.ok(app.requests.every(({ endpoint }) => endpoint === apiBaseUrl + '/chat/completions'));
  }
});

test('a schema-specific rejection tries JSON Object before removing output parameters', async () => {
  const replies = [
    json({ error: { message: 'response_format json_schema is not supported by this model.' } }, 400),
    json({ error: { message: 'JSON Object mode is not supported.' } }, 400),
    chatReply()
  ];
  const app = setUp((_, attempt) => replies[attempt - 1]);
  app.load({ apiMode: 'tencent_tokenhub', apiBaseUrl: 'https://fixture.invalid' });
  assert.equal(await app.translate(), translation);
  assert.deepEqual(app.requests.map(({ body }) => body.response_format?.type), ['json_schema', 'json_object', undefined]);
  assert.equal(new Set(app.requests.map(({ endpoint }) => endpoint)).size, 1);
});

test('Kimi Responses falls back directly when a compatibility endpoint rejects the text field', async () => {
  const app = setUp((_, attempt) => attempt === 1
    ? json({ error: { message: 'Unknown parameter: "text"' } }, 400)
    : json({ output_text: translation }));
  app.load({ apiMode: 'moonshot_kimi_responses', apiBaseUrl: 'https://fixture.invalid' });
  assert.equal(await app.translate(), translation);
  assert.deepEqual(app.requests.map(({ body }) => body.text?.format.type), ['json_object', undefined]);
});

test('Gemini falls back to the OpenAPI schema field when the newer field is rejected', async () => {
  const app = setUp((request, attempt) => attempt === 1
    ? json({ error: { message: 'Invalid JSON payload received. Unknown name "responseJsonSchema" at generation_config.' } }, 400)
    : replyForEndpoint(request));
  app.load({ apiMode: 'google_gemini', apiBaseUrl: 'https://fixture.invalid' });
  assert.equal(await app.translate(), translation);
  const [initial, alternate] = app.requests.map(({ body }) => body.generationConfig);
  assert.equal(initial.responseJsonSchema.type, 'object');
  assert.equal(initial.responseSchema, undefined);
  assert.equal(alternate.responseJsonSchema, undefined);
  assert.equal(alternate.responseMimeType, 'application/json');
  assert.equal(alternate.responseSchema.type, 'OBJECT');
  assert.equal(alternate.responseSchema.additionalProperties, undefined);
});

test('DashScope retries a required thinking default and keeps SSE when JSON mode is rejected', async () => {
  const app = setUp((_, attempt) => {
    if (attempt === 1) {
      return json({ code: 'InvalidParameter', message: 'The value of the enable_thinking parameter is restricted to True.' }, 400);
    }
    if (attempt === 2) {
      return sse({ code: 'InvalidParameter', message: 'Json mode response is not supported when enable_thinking is true' });
    }
    return sse({ output: { text: translation, finish_reason: 'stop' } });
  });
  app.load({ apiMode: 'alibaba_qwen_multimodal', model: 'qwen3.7-plus', apiBaseUrl: 'https://fixture.invalid' });
  assert.equal(await app.translate(), translation);
  const params = app.requests.map(({ body }) => body.parameters);
  assert.deepEqual(params.map(({ enable_thinking }) => enable_thinking), [false, undefined, undefined]);
  assert.deepEqual(params.map(({ response_format }) => response_format?.type), ['json_schema', 'json_schema', undefined]);
  assert.ok(app.requests.every(({ headers, body }) => headers['X-DashScope-SSE'] === 'enable' && body.parameters.incremental_output));
});

test('structured format fallback respects the toggle and excludes authorization failures', async () => {
  for (const [structuredOutputAutoFallback, status] of [[false, 400], [true, 401]]) {
    const app = setUp(() => json({ error: { message: 'json_schema unsupported' } }, status));
    app.load({ apiMode: 'openai_chat_completions', apiBaseUrl: 'https://fixture.invalid', structuredOutputAutoFallback });
    await assert.rejects(app.translate(), /json_schema unsupported/);
    assert.equal(app.requests.length, 1);
  }
});

test('segment validation handles a JSON fence and retries invalid shape or IDs', () => {
  const { response } = setUp();
  assert.equal(response.parseTranslationResponse('```json\n' + translation + '\n```')[0].text, '你好');
  assert.throws(
    () => response.parseTranslationResponse('```json\n{"incorrect":[{"id":"p1","text":"你好"}]}\n```'),
    { retryable: true, message: /missing segments array/ }
  );
  assert.throws(
    () => response.validateTranslationResult(segments, [{ id: 'unknown', text: '你好' }]),
    { retryable: true, message: /Missing translation id/ }
  );
  assert.throws(
    () => response.validateTranslationResult(segments, [{ id: 'p1', text: {} }]),
    { retryable: true, message: /Invalid translated segment shape/ }
  );
});

test('all Providers keep the system prefix stable and only documented APIs get a cache key', async () => {
  const app = setUp();
  const routingProviders = [
    'openai_responses', 'openai_chat_completions', 'azure_openai_responses', 'azure_openai_chat_completions',
    'xai_grok_responses', 'xai_grok_chat_completions', 'moonshot_kimi_responses', 'moonshot_kimi_chat_completions',
    'volcengine_ark_chat_completions', 'volcengine_ark_responses',
    'tencent_tokenhub', 'mistral_ai_mistral'
  ];
  for (const provider of app.providers.PROVIDERS) {
    const { id: apiMode, format } = provider;
    const publisher = '/v1/projects/demo/locations/global/publishers/google';
    const apiBaseUrl = 'https://fixture.invalid' + (apiMode === 'google_vertex_ai' ? publisher : '');
    app.load({ apiMode, apiBaseUrl, promptCacheKey: 'normal-key', promptCacheKeyPlaceholder: 'placeholder-key' });

    await app.translate('First paragraph', 'Stable instructions');
    await app.translate('Second paragraph', 'Stable instructions');
    await app.translate('First paragraph with placeholders', 'Placeholder instructions', { placeholderRules: true });
    const calls = app.requests.slice(-3);
    const [first, second, placeholder] = calls.map(({ body }) => body);
    const expectedKeys = routingProviders.includes(apiMode)
      ? ['normal-key', 'normal-key', 'placeholder-key']
      : [undefined, undefined, undefined];
    assert.deepEqual([first, second, placeholder].map((body) => body.prompt_cache_key), expectedKeys, apiMode);
    assert.deepEqual(calls.map(({ headers }) => headers['X-Session-ID']),
      apiMode === 'tencent_tokenhub' ? expectedKeys : [undefined, undefined, undefined], apiMode);
    const getPrefix = (body) => body.instructions ?? body.systemInstruction ?? body.system ??
      (format === 'responses' ? body.input[0] : (body.input?.messages ?? body.messages)[0]);
    assert.deepEqual(getPrefix(first), getPrefix(second), apiMode);
    assert.match(JSON.stringify(getPrefix(first)), /Stable instructions/, apiMode);
    assert.match(JSON.stringify(getPrefix(placeholder)), /Placeholder instructions/, apiMode);
    if (apiMode === 'moonshot_kimi_responses') {
      assert.equal(first.instructions, 'Stable instructions');
      assert.equal(first.input, 'First paragraph');
    } else {
      assert.equal(first.instructions, undefined, apiMode);
    }
    assert.equal(first.cache_id, undefined, apiMode);
    assert.equal(first.cachedContent, undefined, apiMode);
    assert.doesNotMatch(JSON.stringify(first), /cache_control|prompt_cache_breakpoint/, apiMode);
  }
});

test('OpenAI and Azure newer GPT models mark the static block in both APIs', async () => {
  const app = setUp();
  const apiBaseUrl = 'https://fixture.invalid';
  for (const service of ['openai', 'azure_openai']) {
    for (const format of ['responses', 'chat_completions']) {
      app.load({ apiMode: service + '_' + format, apiBaseUrl, model: 'gpt-5.6-luna' });
      await app.translate();
      const { body } = app.requests.at(-1);
      const [prefix, user] = body.input ?? body.messages;
      assert.equal(prefix.role, format === 'responses' || service === 'openai' ? 'developer' : 'system');
      assert.deepEqual(prefix.content, [{
        type: format === 'responses' ? 'input_text' : 'text',
        text: 'Return a JSON translation.',
        prompt_cache_breakpoint: { mode: 'explicit' }
      }]);
      assert.equal(user.role, 'user');
      assert.doesNotMatch(JSON.stringify(user), /prompt_cache_breakpoint/);
      assert.deepEqual(body.prompt_cache_options, { mode: 'explicit', ttl: '30m' });
      assert.equal(body.prompt_cache_retention, undefined);
    }
  }
  for (const [apiMode, model, retention] of [
    ['openai_responses', 'gpt-4.1-2025-04-14', '24h'],
    ['openai_responses', 'gpt-4o-mini', undefined],
    ['azure_openai_responses', 'team-translation-deployment', undefined]
  ]) {
    app.load({ apiMode, apiBaseUrl, model });
    await app.translate();
    const { body } = app.requests.at(-1);
    assert.equal(body.prompt_cache_retention, retention);
    assert.equal(body.prompt_cache_options, undefined);
    assert.equal(typeof body.input[0].content, 'string');
  }
  app.load({
    apiMode: 'azure_openai_responses', apiBaseUrl, model: 'team-translation-deployment', providerPrefixCacheEnabled: true
  });
  await app.translate();
  const deployment = app.requests.at(-1).body;
  assert.equal(deployment.input[0].content[0].prompt_cache_breakpoint.mode, 'explicit');
  assert.equal(deployment.prompt_cache_options.mode, 'explicit');
});

test('OpenAI Responses prewarms only the fixed prefix after a measured miss, once per cooldown', async () => {
  const app = setUp(({ body }) => {
    if (body.prompt_cache_options.prewarm) return json({ status: 'completed' });
    if (body.messages) return json({
      ...JSON.parse(chatReply().text),
      usage: { prompt_tokens_details: { cached_tokens: 0 } }
    });
    const call = app.requests.length;
    return json({
      output_text: translation,
      ...(call === 1 ? {} : { usage: { input_tokens_details: {
        cached_tokens: 0,
        cache_write_tokens: call === 2 ? 1024 : 0
      } } })
    });
  }, { logs: [] });
  const config = {
    apiBaseUrl: 'https://fixture.invalid',
    model: 'gpt-6.2-sol',
    promptCachePrewarmEnabled: true,
    promptCachePrewarmMissThreshold: 1
  };
  app.load({ ...config, apiMode: 'openai_responses' });
  for (let i = 0; i < 4; i += 1) await app.translate('Content ' + i);
  assert.equal(app.requests.length, 5);
  const [coldRequest, prewarmRequest, laterRequest] = app.requests.slice(2).map(({ body }) => body);
  assert.deepEqual(prewarmRequest.input, coldRequest.input.slice(0, 1));
  assert.deepEqual(laterRequest.input.slice(0, 1), prewarmRequest.input);
  assert.equal(prewarmRequest.prompt_cache_key, coldRequest.prompt_cache_key);
  assert.deepEqual(prewarmRequest.text, coldRequest.text);
  assert.equal(prewarmRequest.prompt_cache_options.prewarm, true);
  assert.equal(laterRequest.prompt_cache_options.prewarm, undefined);

  app.load({ ...config, apiMode: 'openai_chat_completions' });
  await app.translate();
  assert.equal(app.requests.length, 6);
  assert.equal(app.requests.at(-1).body.prompt_cache_options.prewarm, undefined);
});

test('an older OpenAI proxy can reject cache hints while retaining the structured format', async () => {
  const app = setUp((request, attempt) => attempt === 1
    ? json({ error: { code: 'unknown_parameter', param: 'prompt_cache_options', message: 'Extra input' } }, 400)
    : replyForEndpoint(request));
  const apiBaseUrl = 'https://proxy.invalid/v1/';
  app.load({ apiMode: 'responses', apiBaseUrl, model: 'gpt-5.6-luna' });
  assert.equal(await app.translate(), translation);
  const [first, fallback] = app.requests;
  assert.equal(first.endpoint, 'https://proxy.invalid/v1/responses');
  assert.equal(fallback.endpoint, first.endpoint);
  assert.deepEqual(fallback.body.text, first.body.text);
  assert.equal(fallback.body.input[0].content, 'Return a JSON translation.');
  assert.equal(fallback.body.prompt_cache_options, undefined);
  assert.equal(fallback.body.prompt_cache_key, undefined);
});

test('Claude and both Qwen adapters can cache only the fixed system message', async () => {
  const app = setUp();
  app.load({ apiMode: 'anthropic_claude', apiBaseUrl: 'https://fixture.invalid', providerPrefixCacheEnabled: true });
  assert.equal(await app.translate(), translation);
  const claude = app.requests.at(-1).body;
  assert.deepEqual(claude.system, [{
    type: 'text', text: 'Return a JSON translation.', cache_control: { type: 'ephemeral' }
  }]);
  assert.doesNotMatch(JSON.stringify(claude.messages), /cache_control/);
  for (const mode of ['alibaba_qwen_text', 'alibaba_qwen_multimodal']) {
    app.load({ apiMode: mode, apiBaseUrl: 'https://fixture.invalid', providerPrefixCacheEnabled: true });
    await app.translate('Changing text');
    const { body, headers } = app.requests.at(-1);
    const [system, user] = body.input.messages;
    assert.equal(system.content[0].type, 'text');
    assert.match(system.content[0].text, /^Return a JSON translation\./);
    assert.deepEqual(system.content[0].cache_control, { type: 'ephemeral' });
    assert.deepEqual(user.content, [{ text: 'Changing text' }]);
    assert.equal(headers['X-DashScope-SSE'], 'enable');
    assert.deepEqual(body.parameters.response_format, { type: 'json_object' });
  }
});

test('a legacy Qwen proxy can reject cache blocks while keeping its exact URL and streaming retry', async () => {
  const app = setUp((request, attempt) => {
    if (attempt === 1) return json({ message: 'messages[0].content must be a string', code: 'InvalidParameter' }, 400);
    if (attempt === 2) return json({ message: 'This model requires SSE streaming', code: 'InvalidParameter' }, 400);
    assert.equal(request.headers['X-DashScope-SSE'], 'enable');
    return sse({ output: { text: translation, finish_reason: 'stop' } });
  });
  const apiBaseUrl = 'https://proxy.invalid/private/rewrite/?region=cn&model=qwen';
  app.load({ apiMode: 'qwen', apiBaseUrl, providerPrefixCacheEnabled: true });
  assert.equal(await app.translate(), translation);
  assert.equal(app.requests.length, 3);
  for (const { endpoint, body } of app.requests) {
    assert.equal(endpoint, apiBaseUrl);
    assert.equal(body.parameters.response_format.type, 'json_object');
  }
  assert.deepEqual(app.requests[0].body.input.messages[0].content[0].cache_control, { type: 'ephemeral' });
  assert.equal(typeof app.requests[1].body.input.messages[0].content, 'string');
});

test('Gemini cachedContents is shared across frames and scoped by endpoint and API key', async () => {
  const worker = setUpPrefixCacheWorker((request, count) => json({ name: 'cachedContents/shared-' + count }));
  const first = setUp(replyForEndpoint, { worker });
  const second = setUp(replyForEndpoint, { worker });
  const settings = {
    apiMode: 'google',
    apiBaseUrl: 'https://proxy.invalid/passthrough/v1beta',
    model: 'gemini-3.1-pro',
    googleCacheEnabled: true,
    promptCacheRetention: 'in_memory'
  };
  first.load(settings);
  second.load(settings);
  await Promise.all([first.translate('Paragraph one'), second.translate('Paragraph two')]);
  assert.equal(worker.requests.length, 1);
  assert.equal(worker.requests[0].endpoint, settings.apiBaseUrl + '/cachedContents');
  assert.deepEqual(worker.requests[0].body, {
    model: 'models/gemini-3.1-pro',
    systemInstruction: { parts: [{ text: 'Return a JSON translation.' }] }
  });
  for (const app of [first, second]) {
    assert.equal(app.requests[0].endpoint, settings.apiBaseUrl + '/models/gemini-3.1-pro:generateContent');
    assert.equal(app.requests[0].body.cachedContent, 'cachedContents/shared-1');
    assert.equal(app.requests[0].body.systemInstruction, undefined);
    assert.equal(app.requests[0].body.generationConfig.responseMimeType, 'application/json');
  }

  second.load({ ...settings, apiKey: 'another-api-key' });
  await second.translate();
  second.load({ ...settings, apiBaseUrl: 'https://another-proxy.invalid/v1beta', promptCacheRetention: '90s' });
  await second.translate();
  assert.equal(worker.requests.length, 3);
  assert.equal(worker.records.size, 3);
  assert.doesNotMatch(JSON.stringify([...worker.records]), /fixture-key|another-api-key|Return a JSON translation/);
  assert.equal(worker.requests[1].headers['x-goog-api-key'], 'another-api-key');
  assert.equal(worker.requests[2].body.ttl, '90s');
  assert.equal(second.requests.at(-1).body.cachedContent, 'cachedContents/shared-3');
});

test('a rejected Gemini cache reference is invalidated and translated with inline instructions', async () => {
  const worker = setUpPrefixCacheWorker((request, count) => json({ name: 'cachedContents/id-' + count }));
  const app = setUp((request, attempt) => attempt === 1
    ? json({ error: { status: 'NOT_FOUND', message: 'CachedContent is expired or unavailable.' } }, 404)
    : replyForEndpoint(request), { worker });
  app.load({ apiMode: 'google_gemini', apiBaseUrl: 'https://fixture.invalid', googleCacheEnabled: true });
  assert.equal(await app.translate(), translation);
  assert.equal(app.requests.length, 2);
  const [withCache, inline] = app.requests.map(({ body }) => body);
  assert.equal(withCache.cachedContent, 'cachedContents/id-1');
  assert.equal(inline.cachedContent, undefined);
  assert.equal(inline.systemInstruction.parts[0].text, 'Return a JSON translation.');
  assert.deepEqual(inline.generationConfig, withCache.generationConfig);
  await app.translate();
  assert.equal(worker.requests.length, 2);
  assert.equal(app.requests.at(-1).body.cachedContent, 'cachedContents/id-2');
});

test('a gateway that rejects Gemini cache references shares the cooldown across clients', async () => {
  const worker = setUpPrefixCacheWorker((_, count) => json({ name: 'cachedContents/id-' + count }));
  let acceptsCache = false;
  const reply = (request) => request.body.cachedContent && !acceptsCache
    ? json({ error: { status: 'INVALID_ARGUMENT', message: 'Unknown name cachedContent: Cannot find field.' } }, 400)
    : replyForEndpoint(request);
  const first = setUp(reply, { worker });
  const second = setUp(reply, { worker });
  const settings = {
    apiMode: 'google_gemini', apiBaseUrl: 'https://fixture.invalid', googleCacheEnabled: true, promptCacheRetention: 'in_memory'
  };
  first.load(settings);
  second.load(settings);
  assert.equal(await first.translate('First paragraph'), translation);
  assert.deepEqual(first.requests.map(({ body }) => body.cachedContent), ['cachedContents/id-1', undefined]);
  worker.advance(4 * 60 * 1000);
  await Promise.all([first.translate('Second paragraph'), second.translate('Third paragraph')]);
  assert.equal(worker.requests.length, 1);
  assert.equal(first.requests.length + second.requests.length, 4);
  worker.advance(2 * 60 * 1000);
  acceptsCache = true;
  assert.equal(await second.translate('Fourth paragraph'), translation);
  assert.equal(worker.requests.length, 1);
  assert.equal(second.requests.at(-1).body.cachedContent, 'cachedContents/id-1');
  worker.advance(54 * 60 * 1000 + 1);
  assert.equal(await second.translate('Fifth paragraph'), translation);
  assert.equal(worker.requests.length, 2);
  assert.equal(second.requests.at(-1).body.cachedContent, 'cachedContents/id-2');
});

test('repeated missing-cache replies back off after one immediate replacement', async () => {
  const worker = setUpPrefixCacheWorker((_, count) => json({ name: 'cachedContents/id-' + count }));
  const app = setUp((request) => request.body.cachedContent
    ? json({ error: { status: 'NOT_FOUND', message: 'Cached content not found.' } }, 404)
    : replyForEndpoint(request), { worker });
  app.load({ apiMode: 'google_gemini', apiBaseUrl: 'https://fixture.invalid', googleCacheEnabled: true });
  for (const paragraph of ['First', 'Second', 'Third']) assert.equal(await app.translate(paragraph), translation);
  assert.equal(worker.requests.length, 2);
  assert.deepEqual(app.requests.map(({ body }) => body.cachedContent),
    ['cachedContents/id-1', undefined, 'cachedContents/id-2', undefined, undefined]);
});

test('Gemini 4 uses the stable inline prefix and unsupported cache creation cools down', async () => {
  const worker = setUpPrefixCacheWorker(() => json({ error: { message: 'Minimum cacheable token count not reached.' } }, 400));
  const app = setUp(replyForEndpoint, { worker, logs: [] });
  const settings = {
    apiMode: 'google_gemini', apiBaseUrl: 'https://fixture.invalid', googleCacheEnabled: true
  };
  app.load({ ...settings, model: 'models/gemini-4-flash-preview' });
  await app.translate();
  assert.equal(worker.requests.length, 0);
  app.load({ ...settings, model: 'gemini-3.1-pro' });
  await app.translate();
  await app.translate();
  assert.equal(worker.requests.length, 1);
  worker.advance(5 * 60 * 1000 + 1);
  await app.translate();
  assert.equal(worker.requests.length, 2);
  assert.ok(app.requests.every(({ body }) => body.systemInstruction && !body.cachedContent));
});

test('Vertex AI uses the project cache route and reuses the resource after an OAuth refresh', async () => {
  const project = 'projects/demo/locations/global';
  const name = project + '/cachedContents/5678';
  const worker = setUpPrefixCacheWorker(() => json({ name }));
  const app = setUp(replyForEndpoint, { worker });
  const parentUrl = 'https://fixture.invalid/v1/' + project;
  const settings = {
    apiMode: 'google_vertex_ai',
    apiBaseUrl: parentUrl + '/publishers/google',
    model: 'gemini-3.1-pro',
    providerPrefixCacheEnabled: true,
    promptCacheRetention: 'in_memory'
  };
  app.load(settings);
  await app.translate();
  app.load({ ...settings, apiKey: 'refreshed-token' });
  await app.translate('Different content');
  assert.equal(worker.requests.length, 1);
  assert.equal(worker.requests[0].endpoint, parentUrl + '/cachedContents');
  assert.equal(worker.requests[0].body.model, project + '/publishers/google/models/gemini-3.1-pro');
  assert.equal(worker.requests[0].body.ttl, '3600s');
  assert.equal(app.requests[1].headers.Authorization, 'Bearer refreshed-token');
  for (const { endpoint, body } of app.requests) {
    assert.equal(endpoint, settings.apiBaseUrl + '/models/gemini-3.1-pro:generateContent');
    assert.equal(body.cachedContent, name);
    assert.equal(body.systemInstruction, undefined);
  }
});

test('Qianfan sends only the remaining messages with cache_id and respects rolling expiration', async () => {
  const worker = setUpPrefixCacheWorker((request, count) => json({ id: 'cache-fixture-' + count, ttl: 3600 }));
  const app = setUp(replyForEndpoint, { worker });
  app.load({
    apiMode: 'baidu_qianfan', apiBaseUrl: 'https://fixture.invalid',
    providerPrefixCacheEnabled: true, promptCacheRetention: 'in_memory'
  });
  await app.translate();
  assert.equal(worker.requests[0].endpoint, 'https://fixture.invalid/v2/caching');
  assert.deepEqual(worker.requests[0].body, {
    model: 'fixture-model',
    messages: [{ role: 'system', content: 'Return a JSON translation.' }],
    mode: 'common_prefix',
    ttl: 3600
  });

  worker.advance(40 * 60 * 1000);
  await app.translate();
  worker.advance(24 * 60 * 1000);
  await app.translate();
  worker.advance(49 * 60 * 1000);
  await app.translate();
  assert.equal(worker.requests.length, 1);
  for (const { body } of app.requests) {
    assert.equal(body.cache_id, 'cache-fixture-1');
    assert.deepEqual(body.messages.map(({ role }) => role), ['user']);
    assert.equal(body.response_format.type, 'json_schema');
  }
  worker.advance(61 * 60 * 1000);
  await app.translate();
  assert.equal(worker.requests.length, 2);
  assert.equal(app.requests.at(-1).body.cache_id, 'cache-fixture-2');
});

test('reports real cache counts from JSON and SSE without treating missing usage as a miss', async () => {
  const logs = [];
  const cases = [
    ['google_gemini', json({
      candidates: [{ content: { parts: [{ text: translation }] }, finishReason: 'STOP' }],
      usageMetadata: { cachedContentTokenCount: 1328 }
    }), /read=1328$/],
    ['deepseek_chat_completions', json({
      choices: [{ message: { content: translation }, finish_reason: 'stop' }],
      usage: { prompt_cache_hit_tokens: 3072, prompt_cache_miss_tokens: 1024 }
    }), /read=3072$/],
    ['anthropic_claude', sse(
      { type: 'message_start', message: { usage: { cache_read_input_tokens: 1024, cache_creation_input_tokens: 512 } } },
      { type: 'content_block_delta', delta: { type: 'text_delta', text: translation } },
      { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { cache_read_input_tokens: null, output_tokens: 17 } },
      { type: 'message_stop' }
    ), /read=1024, written=512$/],
    ['alibaba_qwen_text', sse({
      output: { text: translation, finish_reason: 'stop' },
      usage: { prompt_tokens_details: { cached_tokens: 2048, cache_creation_input_tokens: 0 } }
    }), /read=2048, written=0$/],
    ['moonshot_kimi_chat_completions', sse(
      { choices: [{ delta: { content: translation }, finish_reason: 'stop' }], usage: { prompt_tokens_details: { cached_tokens: 0 } } },
      { choices: [], usage: { prompt_tokens_details: { cached_tokens: null, cache_write_tokens: 1024 } } },
      '[DONE]'
    ), /read=0, written=1024$/],
    ['volcengine_ark_responses', sse({
      type: 'response.completed', response: { output_text: translation, usage: { input_tokens_details: { cached_tokens: 1152 } } }
    }), /read=1152$/]
  ];
  for (const [apiMode, result, expected] of cases) {
    logs.length = 0;
    const app = setUp(() => result, { logs });
    app.load({ apiMode, apiBaseUrl: 'https://fixture.invalid' });
    assert.equal(await app.translate(), translation);
    assert.equal(logs.length, 1, apiMode);
    assert.match(logs[0], expected, apiMode);
  }
  logs.length = 0;
  const app = setUp(chatReply, { logs });
  app.load({ apiMode: 'cohere_compatibility_api', apiBaseUrl: 'https://fixture.invalid' });
  await app.translate();
  assert.deepEqual(logs, []);
});
