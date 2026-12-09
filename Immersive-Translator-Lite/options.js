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

'use strict';

const SHARED_CONFIG = window.LocalBlockTranslatorSharedConfig;
const PROVIDER_CONFIG = window.LocalBlockTranslatorProviders;
const PROVIDER_CACHE = window.LocalBlockTranslatorProviderCache;
const SETTINGS_SCHEMA_VERSION = SHARED_CONFIG.SETTINGS_SCHEMA_VERSION;
const DEFAULT_CONFIG_BASE = SHARED_CONFIG.DEFAULT_TRANSLATION_CONFIG;
const FIELD_TYPES = SHARED_CONFIG.FIELD_TYPES;
const MESSAGE_TYPES = {
  SETTINGS_UPDATED: 'SETTINGS_UPDATED',
  CLEAR_REQUEST_CACHE: 'CLEAR_REQUEST_CACHE'
};
const REQUEST_CACHE_STORAGE_PREFIX = SHARED_CONFIG.CONSTANTS.REQUEST_CACHE_STORAGE_PREFIX;
const RESPONSE_INSTRUCTIONS_STORAGE_KEY = SHARED_CONFIG.CONSTANTS.RESPONSE_INSTRUCTIONS_STORAGE_KEY;

function getDefaultConfig() {
  return SHARED_CONFIG.createDefaultTranslationConfig({ generateUuid });
}

function getDefaultSettings() {
  return SHARED_CONFIG.createDefaultSettings({ generateUuid });
}

const I18N_TEXT = {
  zh: {
    htmlLang: 'zh-CN',
    documentTitle: '沉浸式翻译设置',
    heading: '沉浸式翻译设置',
    subtitle: '常规配置通过 chrome.storage.sync 保存，长系统指令保存在本机，并应用到所有 frame。',
    sectionTitles: {
      system: 'System Settings',
      language: 'Language Settings',
      api: 'API Settings',
      request: 'Request Settings',
      hotkey: 'Hotkey Settings',
      debug: 'Debug Settings'
    },
    buttons: {
      save: '保存设置',
      reset: '重置设置',
      generate: '生成',
      cleanCache: '清空缓存',
      testConnection: '测试连接',
      testingConnection: '测试中',
      importConfig: '导入配置',
      exportConfig: '导出配置',
      googleSync: 'Google Sync',
      syncing: '同步中',
      show: '显示',
      hide: '隐藏',
      cancel: '取消',
      confirmReset: '确认重置',
      confirmImport: '确认导入'
    },
    status: {
      saved: '设置已保存。',
      resetDone: '已恢复默认设置并保存。',
      cacheCleared: '请求缓存已清空。',
      connectionOk: '连接测试成功。',
      connectionFailedPrefix: '连接测试失败',
      connectionMissingConfig: '请先填写 API 端点地址、访问令牌和模型名称。',
      connectionInvalidBaseUrl: 'API 端点地址必须是完整的 http(s) URL。',
      connectionInvalidResponse: 'API 返回格式不符合当前 Provider。',
      configExported: '配置已导出为 JSON。',
      configImported: '配置已导入并保存。',
      configImportCanceled: '已取消导入配置。',
      configImportInvalid: '配置文件不是有效的 JSON 设置。',
      configExportFailedPrefix: '导出配置失败',
      configImportFailedPrefix: '导入配置失败',
      googleSyncDone: '常规配置已覆盖 chrome.storage.sync，长系统指令已保存到本机。',
      googleSyncFailedPrefix: 'Google Sync 失败',
      saveFailedPrefix: '保存失败',
      cacheClearFailedPrefix: '清空缓存失败',
      initFailedPrefix: '初始化失败',
      apiEndpointPreviewLabel: '完整请求地址',
      apiEndpointPreviewEmpty: '填写 API 端点地址后会显示自动拼接的完整请求地址。',
      qwenEndpointPreviewEmpty:
        'Qwen 需要填写完整 API Endpoint URL，例如纯文本 generation 或多模态 generation 地址。'
    },
    dialogs: {
      resetTitle: '确认重置设置',
      resetConfirm: '确定要将所有配置重置为默认值吗？此操作会立即覆盖当前设置。',
      cleanCacheTitle: '确认清空缓存',
      cleanCacheConfirm: '确定要清空请求缓存吗？此操作会删除所有已缓存翻译结果。',
      importTitle: '确认导入配置',
      importConfirm: '导入 JSON 配置会覆盖当前所有配置。确定要继续吗？'
    },
    labels: {
      enabled: '插件开关',
      uiTheme: '主题',
      apiMode: 'API Provider',
      selectionBoxStyle: '选框样式',
      selectionBoxOpacity: '选框不透明度',
      injectIntoIframes: '在 iframe 中生效',
      apiBaseUrl: 'API 端点地址',
      apiKey: '访问令牌',
      model: '模型名称',
      sourceLang: '源语言',
      targetLang: '目标语言',
      hotkey: '开始/结束选择快捷键',
      selectionMode: '选择模式',
      multipleSelectionMode: '多选模式',
      multipleSelectionModeHotkey: '多选模式按键',
      multipleSelectionMergeRequest: '多选合并请求',
      temperature: 'Temperature',
      maxOutputTokens: '最大输出 Token 数',
      maxConcurrentRequests: 'API 并发请求数',
      requestTimeoutSeconds: 'Request Timeout (Second)',
      maxSegmentsPerRequest: '单次请求最大分段数',
      maxRequestRetries: '最大请求重试次数',
      requestCacheEnabled: '请求缓存',
      promptCachePrewarmEnabled: '提示词缓存预热',
      promptCachePrewarmMissThreshold: '缓存预热触发阈值',
      requestCacheTimeoutHours: '请求缓存超时（小时）',
      cleanRequestCache: '清空请求缓存',
      outputFormat: '输出格式',
      serviceTier: 'Service Tier',
      reasoningEffort: '推理强度',
      reasoningSummary: 'Reasoning Summary',
      googleCacheEnabled: 'Gemini 显式前缀缓存',
      providerPrefixCacheEnabled: '服务端显式前缀缓存',
      deepSeekThinkingEnabled: 'DeepSeek 思考模式',
      qwenThinkingEnabled: 'Qwen Thinking',
      qwenThinkingBudget: 'Thinking Budget',
      promptCacheKey: '提示词缓存键（普通模式）',
      promptCacheKeyPlaceholder: '提示词缓存键（占位符模式）',
      promptCacheRetention: '前缀缓存保留时长',
      structuredOutputAutoFallback: '结构化输出自动降级',
      enableTouchShortcuts: '触控快捷操作',
      threeFingerCancelEnabled: '三指取消',
      doubleTapMaxDelayMs: '双击最大间隔（毫秒）',
      doubleTapMaxMovePx: '双击最大位移（像素）',
      notifyOnDuplicateSelection: '重复选择提醒',
      showLauncher: '显示调试按钮',
      debugHotkey: '热键调试日志',
      debugProcessLog: '流程调试日志',
      debugReorder: '重排调试日志',
      debugRequestLog: 'Request Log',
      debugResponseLog: 'Response Log',
      responseInstructions: '额外系统指令',
      skipRules: 'Skip Rules'
    },
    switchTexts: {
      enabled: '启用翻译插件',
      injectIntoIframes: '允许在所有注入 frame 中运行',
      structuredOutputAutoFallback: '接口拒绝当前格式时，尝试兼容的 JSON 输出方式',
      multipleSelectionMode: '按住多选键可连续选择多个 DOM 块',
      multipleSelectionMergeRequest: '松开多选键后将已选块合并翻译请求',
      requestCacheEnabled: '开启请求结果缓存',
      promptCachePrewarmEnabled: '连续未命中达到阈值时自动预热',
      googleCacheEnabled: '缓存固定系统提示词',
      providerPrefixCacheEnabled: '缓存固定系统提示词',
      deepSeekThinkingEnabled: '启用 DeepSeek thinking',
      qwenThinkingEnabled: '启用 Qwen thinking',
      enableTouchShortcuts: '双击进入、三指取消',
      threeFingerCancelEnabled: '三指触控取消选择模式',
      notifyOnDuplicateSelection: '重复选中时提示',
      showLauncher: '显示页面调试启动按钮',
      debugHotkey: '输出热键调试日志',
      debugProcessLog: '输出分批/校验流程调试日志',
      debugReorder: '输出重排翻译调试日志',
      debugRequestLog: '输出完整请求体 JSON 到控制台',
      debugResponseLog: '输出完整响应正文到控制台'
    },
    tooltips: {
      qwenApiEndpoint:
        '新配置可填写 DashScope 基础地址或完整端点。旧 Qwen 配置继续直接使用保存的完整端点。',
      vertexApiEndpoint:
        '填写包含 /v1/projects/{project}/locations/{location}/publishers/google 的 API 地址。访问令牌使用 Google Cloud OAuth 访问令牌。',
      qwenThinkingBudget:
        '用于 Qwen3.7、Qwen3.6、Qwen3.5、Qwen3-VL、Qwen3 的商业版与开源版模型。',
      reasoningEffort: 'Qwen Provider 下该参数用于控制 DeepSeek-V4 系列的推理力度。'
    },
    placeholders: {
      apiBaseUrl: 'https://api.example.com/v1',
      generationDefault: '自动',
      skipRules:
        '每行一个域名，命中的页面会跳过注入。\n支持行尾逗号，只会提取域名。\n\n示例：\nexample.com\nhttps://docs.example.com/path,\n*.example.org',
      qwenApiEndpoint:
        'https://dashscope.aliyuncs.com/api/v1',
      vertexApiEndpoint:
        'https://aiplatform.googleapis.com/v1/projects/{project}/locations/{location}/publishers/google'
    },
    options: {
      uiTheme: {
        system: '跟随系统',
        light: '浅色模式',
        dark: '夜间模式'
      },
      selectionBoxStyle: {
        dashed: '虚线',
        solid: '实线',
        dotted: '点线',
        double: '双线',
        groove: '凹槽',
        ridge: '凸棱',
        inset: '内嵌',
        outset: '外凸',
        none: '仅显示蒙层'
      },
      selectionMode: {
        sticky: '连续选择（sticky）',
        manual: '单次退出（manual）'
      },
      multipleSelectionModeHotkey: {
        Alt: 'Alt',
        Ctrl: 'Ctrl',
        Shift: 'Shift',
        Meta: 'Meta'
      },
      outputFormat: {
        json_schema: '结构化 JSON（推荐）',
        none: '仅提示词约束 JSON'
      },
      serviceTier: {
        default: 'default',
        fast: 'fast',
        ultrafast: 'ultra fast'
      },
      reasoningEffort: {
        none: 'none（关闭）',
        minimal: 'minimal（极低）',
        low: 'low（低）',
        medium: 'medium（中）',
        high: 'high（高）',
        max: 'max（最高）',
        xhigh: 'xhigh（极高）'
      },
      reasoningSummary: {
        auto: 'auto（自动）',
        concise: 'concise（简略）',
        detailed: 'detailed（详细）'
      },
      promptCacheRetention: {
        in_memory: '1 小时',
        '24h': '24 小时'
      }
    }
  },
  en: {
    htmlLang: 'en',
    documentTitle: 'Immersive Translator Lite Settings',
    heading: 'Immersive Translator Lite Settings',
    subtitle: 'Regular settings use chrome.storage.sync; long system instructions stay local and apply to every frame.',
    sectionTitles: {
      system: 'System Settings',
      language: 'Language Settings',
      api: 'API Settings',
      request: 'Request Settings',
      hotkey: 'Hotkey Settings',
      debug: 'Debug Settings'
    },
    buttons: {
      save: 'Save Settings',
      reset: 'Reset Settings',
      generate: 'Generate',
      cleanCache: 'Clean Cache',
      testConnection: 'Test Connection',
      testingConnection: 'Testing',
      importConfig: 'Import Config',
      exportConfig: 'Export Config',
      googleSync: 'Google Sync',
      syncing: 'Syncing',
      show: 'Show',
      hide: 'Hide',
      cancel: 'Cancel',
      confirmReset: 'Reset Now',
      confirmImport: 'Import Now'
    },
    status: {
      saved: 'Settings saved.',
      resetDone: 'Settings were reset to defaults and saved.',
      cacheCleared: 'Request cache cleared.',
      connectionOk: 'Connection test succeeded.',
      connectionFailedPrefix: 'Connection test failed',
      connectionMissingConfig: 'Fill in the API endpoint URL, access token, and model name first.',
      connectionInvalidBaseUrl: 'API endpoint URL must be a full http(s) URL.',
      connectionInvalidResponse: 'API response does not match the selected Provider.',
      configExported: 'Config exported as JSON.',
      configImported: 'Config imported and saved.',
      configImportCanceled: 'Config import canceled.',
      configImportInvalid: 'The selected file is not valid JSON settings.',
      configExportFailedPrefix: 'Export config failed',
      configImportFailedPrefix: 'Import config failed',
      googleSyncDone: 'Regular settings have overwritten chrome.storage.sync; long system instructions were saved locally.',
      googleSyncFailedPrefix: 'Google Sync failed',
      saveFailedPrefix: 'Save failed',
      cacheClearFailedPrefix: 'Clear cache failed',
      initFailedPrefix: 'Initialization failed',
      apiEndpointPreviewLabel: 'Full Request URL',
      apiEndpointPreviewEmpty: 'Enter an API endpoint URL to preview the full request URL.',
      qwenEndpointPreviewEmpty:
        'Qwen requires the complete API Endpoint URL, such as the text generation or multimodal generation endpoint.'
    },
    dialogs: {
      resetTitle: 'Confirm Reset',
      resetConfirm: 'Reset all settings to defaults? This will immediately overwrite current settings.',
      cleanCacheTitle: 'Confirm Cache Clear',
      cleanCacheConfirm: 'Clear request cache now? This will remove all cached translation results.',
      importTitle: 'Confirm Import',
      importConfirm: 'Importing JSON config will overwrite all current settings. Continue?'
    },
    labels: {
      enabled: 'Extension Enable',
      uiTheme: 'Theme',
      apiMode: 'API Provider',
      selectionBoxStyle: 'Selection Box Style',
      selectionBoxOpacity: 'Selection Box Opacity',
      injectIntoIframes: 'Enable in iFrames',
      apiBaseUrl: 'API Endpoint URL',
      apiKey: 'Access Token',
      model: 'Model Name',
      sourceLang: 'Source Language',
      targetLang: 'Target Language',
      hotkey: 'Selection Mode Hotkey',
      selectionMode: 'Selection Mode',
      multipleSelectionMode: 'Multiple Selection Mode',
      multipleSelectionModeHotkey: 'Multiple Selection Mode Hotkey',
      multipleSelectionMergeRequest: 'Multiple Selection Merge Request',
      temperature: 'Temperature',
      maxOutputTokens: 'Max Output Tokens',
      maxConcurrentRequests: 'API Concurrent Requests',
      requestTimeoutSeconds: 'Request Timeout (Second)',
      maxSegmentsPerRequest: 'Max Segments Per Request',
      maxRequestRetries: 'Maximum Request Retries',
      requestCacheEnabled: 'Request Cache',
      promptCachePrewarmEnabled: 'Prompt Cache Prewarm',
      promptCachePrewarmMissThreshold: 'Cache Prewarm Miss Threshold',
      requestCacheTimeoutHours: 'Request Cache Timeout (hours)',
      cleanRequestCache: 'Clean Request Cache',
      outputFormat: 'Output Format',
      serviceTier: 'Service Tier',
      reasoningEffort: 'Reasoning Effort',
      reasoningSummary: 'Reasoning Summary',
      googleCacheEnabled: 'Gemini Explicit Prefix Cache',
      providerPrefixCacheEnabled: 'Explicit Provider Prefix Cache',
      deepSeekThinkingEnabled: 'DeepSeek Thinking',
      qwenThinkingEnabled: 'Qwen Thinking',
      qwenThinkingBudget: 'Thinking Budget',
      promptCacheKey: 'Prompt Cache Key (Normal Mode)',
      promptCacheKeyPlaceholder: 'Prompt Cache Key (Placeholder Mode)',
      promptCacheRetention: 'Prefix Cache Retention',
      structuredOutputAutoFallback: 'Structured Output Auto Fallback',
      enableTouchShortcuts: 'Touch Shortcuts',
      threeFingerCancelEnabled: 'Three-Finger Cancel',
      doubleTapMaxDelayMs: 'Double-Tap Max Delay (ms)',
      doubleTapMaxMovePx: 'Double-Tap Max Move (px)',
      notifyOnDuplicateSelection: 'Duplicate Selection Notice',
      showLauncher: 'Show Debug Launcher',
      debugHotkey: 'Hotkey Debug Log',
      debugProcessLog: 'Process Debug Log',
      debugReorder: 'Reorder Debug Log',
      debugRequestLog: 'Request Log',
      debugResponseLog: 'Response Log',
      responseInstructions: 'System Instructions',
      skipRules: 'Skip Rules'
    },
    switchTexts: {
      enabled: 'Enable translator extension',
      injectIntoIframes: 'Run in every injected frame',
      structuredOutputAutoFallback: 'Try a compatible JSON output mode if the endpoint rejects the current format',
      multipleSelectionMode: 'Hold a modifier key to select multiple DOM blocks',
      multipleSelectionMergeRequest: 'Merge selected blocks into one translation dispatch on key release',
      requestCacheEnabled: 'Enable request result cache',
      promptCachePrewarmEnabled: 'Prewarm automatically after consecutive cache misses',
      googleCacheEnabled: 'Cache the fixed system instructions',
      providerPrefixCacheEnabled: 'Cache the fixed system instructions',
      deepSeekThinkingEnabled: 'Enable DeepSeek thinking',
      qwenThinkingEnabled: 'Enable Qwen thinking',
      enableTouchShortcuts: 'Double-tap to enter, three-finger to cancel',
      threeFingerCancelEnabled: 'Allow three-finger touch to cancel selection mode',
      notifyOnDuplicateSelection: 'Show warning for duplicate selections',
      showLauncher: 'Show page debug launcher button',
      debugHotkey: 'Print hotkey debug logs',
      debugProcessLog: 'Print batching/validation process logs',
      debugReorder: 'Print reorder debug logs',
      debugRequestLog: 'Print full request body JSON to console',
      debugResponseLog: 'Print full response body to console'
    },
    tooltips: {
      qwenApiEndpoint:
        'For new configurations, enter a DashScope base URL or a full endpoint. Existing Qwen configurations use the full endpoint as saved.',
      vertexApiEndpoint:
        'Include /v1/projects/{project}/locations/{location}/publishers/google in the base URL. Enter a Google Cloud OAuth access token.',
      qwenThinkingBudget:
        'For Qwen3.7, Qwen3.6, Qwen3.5, Qwen3-VL, and Qwen3 commercial/open-source models.',
      reasoningEffort: 'For Qwen Provider, this DashScope parameter controls DeepSeek-V4 reasoning effort.'
    },
    placeholders: {
      apiBaseUrl: 'https://api.example.com/v1',
      generationDefault: 'Automatic',
      skipRules:
        'One domain per line. Matching pages skip injection.\nTrailing commas are allowed; only the domain is extracted.\n\nExamples:\nexample.com\nhttps://docs.example.com/path,\n*.example.org',
      qwenApiEndpoint:
        'https://dashscope.aliyuncs.com/api/v1',
      vertexApiEndpoint:
        'https://aiplatform.googleapis.com/v1/projects/{project}/locations/{location}/publishers/google'
    },
    options: {
      uiTheme: {
        system: 'System',
        light: 'Light',
        dark: 'Dark'
      },
      selectionBoxStyle: {
        dashed: 'Dashed',
        solid: 'Solid',
        dotted: 'Dotted',
        double: 'Double',
        groove: 'Groove',
        ridge: 'Ridge',
        inset: 'Inset',
        outset: 'Outset',
        none: 'Fill only'
      },
      selectionMode: {
        sticky: 'Sticky (continuous selection)',
        manual: 'Manual (exit after each selection)'
      },
      multipleSelectionModeHotkey: {
        Alt: 'Alt',
        Ctrl: 'Ctrl',
        Shift: 'Shift',
        Meta: 'Meta'
      },
      outputFormat: {
        json_schema: 'Structured JSON (recommended)',
        none: 'Prompt-based JSON'
      },
      serviceTier: {
        default: 'default',
        fast: 'fast',
        ultrafast: 'ultra fast'
      },
      reasoningEffort: {
        none: 'none (off)',
        minimal: 'minimal',
        low: 'low',
        medium: 'medium',
        high: 'high',
        max: 'max',
        xhigh: 'xhigh'
      },
      reasoningSummary: {
        auto: 'auto',
        concise: 'concise',
        detailed: 'detailed'
      },
      promptCacheRetention: {
        in_memory: '1 hour',
        '24h': '24 hours'
      }
    }
  }
};

let currentLocale = 'zh';
let isApiKeyVisible = false;
let legacyApiRouting = false;

const OPENAI_REASONING_EFFORT_VALUES = ['none', 'minimal', 'low', 'medium', 'high', 'xhigh'];
const GOOGLE_REASONING_EFFORT_VALUES = ['minimal', 'low', 'medium', 'high'];
const DEEPSEEK_REASONING_EFFORT_VALUES = ['high', 'max'];
const QWEN_REASONING_EFFORT_VALUES = ['high', 'max'];

function normalizeValueByType(rawValue, defaultValue, type) {
  if (type === 'boolean') {
    return typeof rawValue === 'boolean' ? rawValue : defaultValue;
  }

  if (type === 'number') {
    return Number.isFinite(rawValue) ? rawValue : defaultValue;
  }

  return typeof rawValue === 'string' ? rawValue : defaultValue;
}

function normalizeSettings(input) {
  const defaults = getDefaultConfig();
  const source = input && typeof input === 'object' ? SHARED_CONFIG.restoreSyncedSettings(input) : {};
  const result = {
    version: Number.isFinite(source.version) ? source.version : SETTINGS_SCHEMA_VERSION,
    enabled: typeof source.enabled === 'boolean' ? source.enabled : true,
    uiTheme: ['light', 'dark', 'system'].includes(source.uiTheme) ? source.uiTheme : 'system',
    translationConfig: {}
  };

  const sourceConfig =
    source.translationConfig && typeof source.translationConfig === 'object' ? source.translationConfig : {};

  for (const [key, type] of Object.entries(FIELD_TYPES)) {
    if (type === 'optionalNumber') continue;
    result.translationConfig[key] = normalizeValueByType(sourceConfig[key], defaults[key], type);
  }
  if (!Object.prototype.hasOwnProperty.call(sourceConfig, 'promptCacheKeyPlaceholder')) {
    result.translationConfig.promptCacheKeyPlaceholder = result.translationConfig.promptCacheKey;
  }
  if (!['auto', 'concise', 'detailed'].includes(result.translationConfig.reasoningSummary)) {
    result.translationConfig.reasoningSummary = defaults.reasoningSummary;
  }
  if (!['default', 'fast', 'ultrafast'].includes(result.translationConfig.serviceTier)) {
    result.translationConfig.serviceTier = defaults.serviceTier;
  }
  PROVIDER_CONFIG.normalizeProviderConfig(result.translationConfig);
  SHARED_CONFIG.normalizeGenerationConfig(result.translationConfig, sourceConfig);
  SHARED_CONFIG.normalizeSelectionBoxConfig(result.translationConfig);
  if (
    !Number.isFinite(result.translationConfig.qwenThinkingBudget) ||
    result.translationConfig.qwenThinkingBudget <= 0
  ) {
    result.translationConfig.qwenThinkingBudget = defaults.qwenThinkingBudget;
  }
  if (!['in_memory', '24h'].includes(result.translationConfig.promptCacheRetention)) {
    result.translationConfig.promptCacheRetention = defaults.promptCacheRetention;
  }
  if (!['Alt', 'Ctrl', 'Shift', 'Meta'].includes(result.translationConfig.multipleSelectionModeHotkey)) {
    result.translationConfig.multipleSelectionModeHotkey = defaults.multipleSelectionModeHotkey;
  }
  if (
    !Number.isFinite(result.translationConfig.requestCacheTimeoutHours) ||
    result.translationConfig.requestCacheTimeoutHours <= 0
  ) {
    result.translationConfig.requestCacheTimeoutHours = defaults.requestCacheTimeoutHours;
  }
  if (
    !Number.isInteger(result.translationConfig.maxConcurrentRequests) ||
    result.translationConfig.maxConcurrentRequests <= 0
  ) {
    result.translationConfig.maxConcurrentRequests = defaults.maxConcurrentRequests;
  }
  if (
    !Number.isInteger(result.translationConfig.maxRequestRetries) ||
    result.translationConfig.maxRequestRetries < 0
  ) {
    result.translationConfig.maxRequestRetries = defaults.maxRequestRetries;
  }
  if (
    !Number.isInteger(result.translationConfig.promptCachePrewarmMissThreshold) ||
    result.translationConfig.promptCachePrewarmMissThreshold < 1
  ) {
    result.translationConfig.promptCachePrewarmMissThreshold =
      defaults.promptCachePrewarmMissThreshold;
  }

  return result;
}

function getValueForField(field, type) {
  if (type === 'boolean') return Boolean(field.checked);
  if (type === 'optionalNumber') return field.value === '' ? null : field.valueAsNumber;
  if (type === 'number') {
    const parsed = Number(field.value);
    return Number.isFinite(parsed) ? parsed : NaN;
  }
  return field.value;
}

function setFieldValue(field, value, type) {
  if (type === 'boolean') {
    field.checked = Boolean(value);
    return;
  }
  field.value = value == null ? '' : String(value);
  syncCustomSelect(field);
  syncCustomTextarea(field);
}

function detectLocale() {
  const preferred = String(navigator.language || '').toLowerCase();
  return preferred.startsWith('zh') ? 'zh' : 'en';
}

function detectMobileDevice() {
  const uaData = navigator.userAgentData;
  if (uaData && typeof uaData.mobile === 'boolean') {
    return uaData.mobile;
  }

  const hasTouchPoints = Number(navigator.maxTouchPoints) > 0;
  const hasCoarsePointer =
    typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
  return hasTouchPoints && hasCoarsePointer;
}

function applyTouchSettingsVisibility(isMobileDevice) {
  const touchSettingFields = document.querySelectorAll('[data-touch-setting="true"]');
  for (const field of touchSettingFields) {
    field.hidden = !isMobileDevice;
  }
}

function getTextBundle() {
  return I18N_TEXT[currentLocale] || I18N_TEXT.zh;
}

function getCustomSelectState(select) {
  return select?._customSelectState || null;
}

function getSelectOptionText(select) {
  return select.selectedOptions[0]?.textContent || select.options[0]?.textContent || '';
}

function closeCustomSelect(select) {
  const state = getCustomSelectState(select);
  if (!state) return;
  state.wrapper.classList.remove('open');
  state.button.setAttribute('aria-expanded', 'false');
  state.wrapper.closest('.group-card')?.classList.remove('has-open-select');
}

function closeOtherCustomSelects(currentSelect) {
  for (const select of document.querySelectorAll('select')) {
    if (select !== currentSelect) {
      closeCustomSelect(select);
    }
  }
}

function createSelectionBoxPreview() {
  const preview = document.createElement('span');
  preview.className = 'selection-box-preview';
  preview.setAttribute('aria-hidden', 'true');
  preview.append(document.createElement('span'));
  return preview;
}

function updateSelectionBoxPreview(select) {
  const preview = getCustomSelectState(select)?.selectionBoxPreview;
  if (!preview) return;
  const opacity = document.getElementById('selectionBoxOpacity').valueAsNumber;
  SHARED_CONFIG.applySelectionBoxAppearance(preview.firstElementChild, select.value, opacity);
}

function syncCustomSelect(select) {
  const state = getCustomSelectState(select);
  if (!state) return;

  state.value.textContent = getSelectOptionText(select);
  state.button.disabled = select.disabled;
  updateSelectionBoxPreview(select);
  state.menu.replaceChildren(
    ...Array.from(select.options).map((option) => {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'custom-select-option';
      item.dataset.value = option.value;
      item.textContent = option.textContent;
      if (state.selectionBoxPreview) {
        const preview = createSelectionBoxPreview();
        SHARED_CONFIG.applySelectionBoxAppearance(preview.firstElementChild, option.value);
        item.append(preview);
      }
      item.setAttribute('role', 'option');
      item.setAttribute('aria-selected', option.selected ? 'true' : 'false');
      item.disabled = option.disabled;
      item.hidden = option.hidden;
      item.addEventListener('click', () => {
        if (select.value !== option.value) {
          select.value = option.value;
          select.dispatchEvent(new Event('change', { bubbles: true }));
        }
        syncCustomSelect(select);
        closeCustomSelect(select);
        state.button.focus();
      });
      item.addEventListener('keydown', (event) => {
        if (event.key === 'Escape') {
          event.preventDefault();
          closeCustomSelect(select);
          state.button.focus();
          return;
        }

        if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const options = Array.from(state.menu.querySelectorAll('.custom-select-option:not([disabled])'));
        const currentIndex = options.indexOf(item);
        const nextIndex =
          event.key === 'Home'
            ? 0
            : event.key === 'End'
              ? options.length - 1
              : event.key === 'ArrowUp'
                ? Math.max(0, currentIndex - 1)
                : Math.min(options.length - 1, currentIndex + 1);
        options[nextIndex]?.focus();
      });
      return item;
    })
  );
}

function enhanceSelect(select) {
  if (!select || getCustomSelectState(select)) return;

  const wrapper = document.createElement('div');
  wrapper.className = 'custom-select';
  const selectionBoxPreview = select.id === 'selectionBoxStyle' ? createSelectionBoxPreview() : null;
  if (selectionBoxPreview) wrapper.classList.add('selection-box-select');

  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'custom-select-button';
  button.setAttribute('aria-haspopup', 'listbox');
  button.setAttribute('aria-expanded', 'false');

  const value = document.createElement('span');
  value.className = 'custom-select-value';

  const arrow = document.createElement('span');
  arrow.className = 'custom-select-arrow';
  arrow.setAttribute('aria-hidden', 'true');

  const menu = document.createElement('div');
  menu.className = 'custom-select-menu';
  menu.setAttribute('role', 'listbox');

  button.append(value);
  if (selectionBoxPreview) button.append(selectionBoxPreview);
  button.append(arrow);
  select.before(wrapper);
  wrapper.append(select, button, menu);
  select.classList.add('native-select');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  select._customSelectState = { wrapper, button, value, menu, selectionBoxPreview };

  button.addEventListener('click', () => {
    const isOpen = wrapper.classList.contains('open');
    closeOtherCustomSelects(select);
    wrapper.classList.toggle('open', !isOpen);
    button.setAttribute('aria-expanded', isOpen ? 'false' : 'true');
    wrapper.closest('.group-card')?.classList.toggle('has-open-select', !isOpen);
  });

  button.addEventListener('keydown', (event) => {
    if (!['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(event.key)) return;
    event.preventDefault();
    closeOtherCustomSelects(select);
    wrapper.classList.add('open');
    button.setAttribute('aria-expanded', 'true');
    wrapper.closest('.group-card')?.classList.add('has-open-select');

    const selectedOption = stateForSelectOption(menu, true);
    const firstOption = stateForSelectOption(menu, false);
    const optionToFocus = event.key === 'ArrowUp' ? selectedOption || firstOption : firstOption || selectedOption;
    optionToFocus?.focus();
  });

  select.addEventListener('change', () => {
    syncCustomSelect(select);
  });

  syncCustomSelect(select);
}

function stateForSelectOption(menu, selectedOnly) {
  const selector = selectedOnly
    ? '.custom-select-option[aria-selected="true"]:not([disabled])'
    : '.custom-select-option:not([disabled])';
  return menu.querySelector(selector);
}

function enhanceSelects() {
  for (const select of document.querySelectorAll('select')) {
    enhanceSelect(select);
  }
}

function getCustomTextareaState(textarea) {
  return textarea?._customTextareaState || null;
}

function syncCustomTextarea(textarea) {
  const state = getCustomTextareaState(textarea);
  if (!state) return;

  requestAnimationFrame(() => {
    const maxScroll = textarea.scrollHeight - textarea.clientHeight;
    if (maxScroll <= 1) {
      state.wrapper.classList.add('no-scroll');
      state.thumb.style.height = '0px';
      state.thumb.style.transform = 'translateY(0)';
      return;
    }

    state.wrapper.classList.remove('no-scroll');
    const trackHeight = state.track.clientHeight;
    const thumbHeight = Math.max(36, Math.round((textarea.clientHeight / textarea.scrollHeight) * trackHeight));
    const maxThumbTop = Math.max(0, trackHeight - thumbHeight);
    const thumbTop = Math.round((textarea.scrollTop / maxScroll) * maxThumbTop);
    state.thumb.style.height = `${thumbHeight}px`;
    state.thumb.style.transform = `translateY(${thumbTop}px)`;
  });
}

function enhanceTextarea(textarea) {
  if (!textarea || getCustomTextareaState(textarea)) return;

  const wrapper = document.createElement('div');
  wrapper.className = 'custom-textarea';

  const track = document.createElement('div');
  track.className = 'custom-textarea-scrollbar';
  track.setAttribute('aria-hidden', 'true');

  const thumb = document.createElement('div');
  thumb.className = 'custom-textarea-thumb';

  textarea.before(wrapper);
  wrapper.append(textarea, track);
  track.append(thumb);
  textarea.classList.add('custom-textarea-input');

  textarea._customTextareaState = { wrapper, track, thumb };

  textarea.addEventListener('scroll', () => syncCustomTextarea(textarea));
  textarea.addEventListener('input', () => syncCustomTextarea(textarea));

  thumb.addEventListener('pointerdown', (event) => {
    event.preventDefault();
    const startY = event.clientY;
    const startScrollTop = textarea.scrollTop;
    const maxScroll = textarea.scrollHeight - textarea.clientHeight;
    const maxThumbTop = track.clientHeight - thumb.offsetHeight;
    if (maxScroll <= 0 || maxThumbTop <= 0) return;

    const onPointerMove = (moveEvent) => {
      const deltaY = moveEvent.clientY - startY;
      textarea.scrollTop = startScrollTop + (deltaY / maxThumbTop) * maxScroll;
      syncCustomTextarea(textarea);
    };

    const onPointerUp = () => {
      document.removeEventListener('pointermove', onPointerMove);
      document.removeEventListener('pointerup', onPointerUp);
      thumb.classList.remove('dragging');
    };

    thumb.classList.add('dragging');
    document.addEventListener('pointermove', onPointerMove);
    document.addEventListener('pointerup', onPointerUp);
  });

  if (typeof ResizeObserver === 'function') {
    const observer = new ResizeObserver(() => syncCustomTextarea(textarea));
    observer.observe(textarea);
    textarea._customTextareaResizeObserver = observer;
  }

  syncCustomTextarea(textarea);
}

function enhanceTextareas() {
  for (const textarea of document.querySelectorAll('textarea')) {
    enhanceTextarea(textarea);
  }
}

function applySelectOptionTexts(selectId, optionMap) {
  const select = document.getElementById(selectId);
  if (!select || !optionMap) return;
  for (const option of select.options) {
    if (optionMap[option.value]) {
      option.textContent = optionMap[option.value];
    }
  }
  syncCustomSelect(select);
}

function getReasoningEffortValuesForApiMode(apiMode) {
  const provider = PROVIDER_CONFIG.getProvider(apiMode);
  if (apiMode === 'deepseek_chat_completions') return DEEPSEEK_REASONING_EFFORT_VALUES;
  if (PROVIDER_CONFIG.isQwen(provider)) return QWEN_REASONING_EFFORT_VALUES;
  if (provider.format === 'gemini') return GOOGLE_REASONING_EFFORT_VALUES;
  return OPENAI_REASONING_EFFORT_VALUES;
}

function getDefaultReasoningEffortForApiMode(apiMode) {
  const provider = PROVIDER_CONFIG.getProvider(apiMode);
  if (apiMode === 'deepseek_chat_completions' || PROVIDER_CONFIG.isQwen(provider)) return 'high';
  if (provider.format === 'gemini') return 'medium';
  return DEFAULT_CONFIG_BASE.reasoningEffort;
}

function applyReasoningEffortOptions(apiMode, preferredValue) {
  const select = document.getElementById('reasoningEffort');
  if (!select) return;

  const values = getReasoningEffortValuesForApiMode(apiMode);
  const labels = getTextBundle().options.reasoningEffort;
  const currentValue = preferredValue ?? select.value;
  select.replaceChildren(
    ...values.map((value) => {
      const option = document.createElement('option');
      option.value = value;
      option.textContent = labels[value] || value;
      return option;
    })
  );
  select.value = values.includes(currentValue) ? currentValue : getDefaultReasoningEffortForApiMode(apiMode);
  syncCustomSelect(select);
}

function createHelpTooltip(text) {
  const tooltip = document.createElement('span');
  tooltip.className = 'help-tooltip';
  tooltip.setAttribute('tabindex', '0');
  tooltip.setAttribute('aria-label', text);

  const icon = document.createElement('span');
  icon.className = 'help-tooltip-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = '?';

  const bubble = document.createElement('span');
  bubble.className = 'help-tooltip-bubble';
  bubble.setAttribute('role', 'tooltip');
  bubble.textContent = text;

  tooltip.append(icon, bubble);
  return tooltip;
}

function setLabelText(fieldId, text) {
  const field = document.getElementById(fieldId);
  if (!field) return;
  const label = field.closest('.field')?.querySelector('.label');
  if (!label) return;
  label.textContent = text;
}

function setLabelTooltip(fieldId, text, tooltipText) {
  const field = document.getElementById(fieldId);
  if (!field) return;
  const label = field.closest('.field')?.querySelector('.label');
  if (!label) return;
  label.replaceChildren(document.createTextNode(text), createHelpTooltip(tooltipText));
}

function applyI18n() {
  const text = getTextBundle();
  document.documentElement.lang = text.htmlLang;
  document.title = text.documentTitle;
  document.getElementById('pageTitle').textContent = text.heading;
  document.getElementById('pageSubtitle').textContent = text.subtitle;
  document.getElementById('groupTitleSystem').textContent = text.sectionTitles.system;
  document.getElementById('groupTitleLanguage').textContent = text.sectionTitles.language;
  document.getElementById('groupTitleApi').textContent = text.sectionTitles.api;
  document.getElementById('groupTitleRequest').textContent = text.sectionTitles.request;
  document.getElementById('groupTitleHotkey').textContent = text.sectionTitles.hotkey;
  document.getElementById('groupTitleDebug').textContent = text.sectionTitles.debug;
  document.getElementById('saveBtn').textContent = text.buttons.save;
  document.getElementById('resetBtn').textContent = text.buttons.reset;
  document.getElementById('importConfigBtn').textContent = text.buttons.importConfig;
  document.getElementById('exportConfigBtn').textContent = text.buttons.exportConfig;
  document.getElementById('googleSyncBtn').textContent = text.buttons.googleSync;
  document.getElementById('generatePromptCacheKey').textContent = text.buttons.generate;
  document.getElementById('generatePromptCacheKeyPlaceholder').textContent = text.buttons.generate;
  document.getElementById('cleanRequestCache').textContent = text.buttons.cleanCache;
  document.getElementById('testConnectionBtn').textContent = text.buttons.testConnection;
  document.getElementById('apiEndpointPreviewLabel').textContent = text.status.apiEndpointPreviewLabel;
  document.getElementById('confirmTitle').textContent = text.dialogs.resetTitle;
  document.getElementById('confirmCancelBtn').textContent = text.buttons.cancel;
  document.getElementById('confirmOkBtn').textContent = text.buttons.confirmReset;

  const toggleButton = document.getElementById('toggleApiKey');
  toggleButton.textContent = isApiKeyVisible ? text.buttons.hide : text.buttons.show;

  for (const [fieldId, labelText] of Object.entries(text.labels)) {
    setLabelText(fieldId, labelText);
  }

  for (const [fieldId, switchText] of Object.entries(text.switchTexts)) {
    const field = document.getElementById(fieldId);
    if (!field) continue;
    const wrapper = field.closest('.field');
    const switchLabel = wrapper?.querySelector('.switch-text');
    if (switchLabel) switchLabel.textContent = switchText;
  }

  for (const [fieldId, tooltip] of Object.entries(text.tooltips || {})) {
    if (['reasoningEffort', 'qwenApiEndpoint', 'vertexApiEndpoint'].includes(fieldId)) continue;
    setLabelTooltip(fieldId, text.labels[fieldId], tooltip);
  }

  document.getElementById('apiBaseUrl').placeholder = text.placeholders.apiBaseUrl;
  document.getElementById('skipRules').placeholder = text.placeholders.skipRules;
  document.getElementById('maxOutputTokens').placeholder = text.placeholders.generationDefault;
  document.getElementById('temperature').placeholder = text.placeholders.generationDefault;

  applySelectOptionTexts('uiTheme', text.options.uiTheme);
  document.getElementById('apiMode').replaceChildren(
    ...PROVIDER_CONFIG.PROVIDERS.map(({ id, label }) => new Option(label, id))
  );
  document.getElementById('selectionBoxStyle').replaceChildren(
    ...Object.keys(SHARED_CONFIG.SELECTION_BOX_BORDER_WIDTHS).map(
      (style) => new Option(text.options.selectionBoxStyle[style], style)
    )
  );
  applySelectOptionTexts('selectionMode', text.options.selectionMode);
  applySelectOptionTexts('multipleSelectionModeHotkey', text.options.multipleSelectionModeHotkey);
  applySelectOptionTexts('outputFormat', text.options.outputFormat);
  applySelectOptionTexts('serviceTier', text.options.serviceTier);
  applyReasoningEffortOptions(document.getElementById('apiMode')?.value || DEFAULT_CONFIG_BASE.apiMode);
  applySelectOptionTexts('reasoningSummary', text.options.reasoningSummary);
  applySelectOptionTexts('promptCacheRetention', text.options.promptCacheRetention);
}

function openConfirmDialog(message, titleText, okText) {
  const overlay = document.getElementById('confirmOverlay');
  const titleEl = document.getElementById('confirmTitle');
  const messageEl = document.getElementById('confirmMessage');
  const cancelBtn = document.getElementById('confirmCancelBtn');
  const okBtn = document.getElementById('confirmOkBtn');

  titleEl.textContent = titleText || getTextBundle().dialogs.resetTitle;
  messageEl.textContent = message;
  okBtn.textContent = okText || getTextBundle().buttons.confirmReset;
  overlay.classList.remove('hidden');
  overlay.setAttribute('aria-hidden', 'false');
  okBtn.focus();

  return new Promise((resolve) => {
    let done = false;

    const cleanup = (result) => {
      if (done) return;
      done = true;
      overlay.classList.add('hidden');
      overlay.setAttribute('aria-hidden', 'true');
      cancelBtn.removeEventListener('click', onCancel);
      okBtn.removeEventListener('click', onOk);
      overlay.removeEventListener('click', onOverlayClick);
      document.removeEventListener('keydown', onKeydown, true);
      resolve(result);
    };

    const onCancel = () => cleanup(false);
    const onOk = () => cleanup(true);
    const onOverlayClick = (event) => {
      if (event.target === overlay) {
        cleanup(false);
      }
    };
    const onKeydown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        cleanup(false);
      } else if (event.key === 'Enter') {
        event.preventDefault();
        cleanup(true);
      }
    };

    cancelBtn.addEventListener('click', onCancel);
    okBtn.addEventListener('click', onOk);
    overlay.addEventListener('click', onOverlayClick);
    document.addEventListener('keydown', onKeydown, true);
  });
}

function applyTheme(themeMode) {
  const root = document.documentElement;
  if (themeMode === 'system') {
    const prefersDark = window.matchMedia('(prefers-color-scheme: dark)').matches;
    root.dataset.theme = prefersDark ? 'dark' : 'light';
  } else {
    root.dataset.theme = themeMode;
  }
}

function updatePrefixCacheVisibility(provider) {
  const model = document.getElementById('model').value;
  const googleCanCache = PROVIDER_CACHE.supportsGooglePrefixCache(model);
  const geminiExplicit = provider.id === 'google_gemini' && googleCanCache;
  const vertexExplicit = provider.id === 'google_vertex_ai' && googleCanCache;
  const visibility = {
    'google-only': geminiExplicit,
    'provider-prefix-cache': provider.id === 'google_vertex_ai'
      ? vertexExplicit
      : PROVIDER_CACHE.supportsOptionalPrefixCache(provider, model),
    'prefix-cache-lifetime': geminiExplicit || vertexExplicit || provider.id === 'baidu_qianfan',
    'cache-routing': PROVIDER_CACHE.supportsPromptCacheKey(provider),
    'cache-prewarm': PROVIDER_CACHE.supportsPromptCachePrewarm(provider, model)
  };
  for (const [attribute, visible] of Object.entries(visibility)) {
    for (const field of document.querySelectorAll('[data-' + attribute + '="true"]')) {
      field.hidden = !visible;
    }
  }
}

function applyApiModeVisibility(apiMode) {
  applyReasoningEffortOptions(apiMode);
  const text = getTextBundle();
  const provider = PROVIDER_CONFIG.getProvider(apiMode);
  const isOpenAi = ['openai_chat_completions', 'openai_responses'].includes(apiMode);
  const isCustom = apiMode === 'custom_openai_compatible';
  const isDeepSeek = apiMode === 'deepseek_chat_completions';
  const isQwen = PROVIDER_CONFIG.isQwen(provider);
  const isGoogle = apiMode === 'google_gemini';
  const isVertex = apiMode === 'google_vertex_ai';
  const isDeepSeekThinkingOff =
    isDeepSeek && document.getElementById('deepSeekThinkingEnabled')?.checked === false;
  const isQwenThinkingOff =
    isQwen && document.getElementById('qwenThinkingEnabled')?.checked === false;
  const apiBaseUrl = document.getElementById('apiBaseUrl');
  if (isQwen) {
    const qwenBaseUrl = text.placeholders.qwenApiEndpoint;
    apiBaseUrl.placeholder = legacyApiRouting
      ? PROVIDER_CONFIG.buildEndpoint({ apiMode, apiBaseUrl: qwenBaseUrl })
      : qwenBaseUrl;
    setLabelTooltip('apiBaseUrl', text.labels.apiBaseUrl, text.tooltips.qwenApiEndpoint);
  } else if (isVertex) {
    apiBaseUrl.placeholder = text.placeholders.vertexApiEndpoint;
    setLabelTooltip('apiBaseUrl', text.labels.apiBaseUrl, text.tooltips.vertexApiEndpoint);
  } else {
    apiBaseUrl.placeholder = text.placeholders.apiBaseUrl;
    setLabelText('apiBaseUrl', text.labels.apiBaseUrl);
  }

  const reasoningEffortFields = document.querySelectorAll('[data-reasoning-effort-field="true"]');
  const hasReasoningEffort = isOpenAi || isCustom || isDeepSeek || isQwen || isGoogle || isVertex;
  for (const field of reasoningEffortFields) {
    field.hidden = !hasReasoningEffort || isDeepSeekThinkingOff || isQwenThinkingOff;
    if (isQwen) {
      setLabelTooltip('reasoningEffort', text.labels.reasoningEffort, text.tooltips.reasoningEffort);
    } else {
      setLabelText('reasoningEffort', text.labels.reasoningEffort);
    }
  }

  const responsesOnlyFields = document.querySelectorAll('[data-responses-only="true"]');
  for (const field of responsesOnlyFields) {
    field.hidden = apiMode !== 'openai_responses';
  }

  const openAiOnlyFields = document.querySelectorAll('[data-openai-only="true"]');
  for (const field of openAiOnlyFields) {
    field.hidden = !isOpenAi;
  }

  updatePrefixCacheVisibility(provider);

  const qwenOnlyFields = document.querySelectorAll('[data-qwen-only="true"]');
  for (const field of qwenOnlyFields) {
    field.hidden = !isQwen;
  }

  const qwenThinkingOnlyFields = document.querySelectorAll('[data-qwen-thinking-only="true"]');
  for (const field of qwenThinkingOnlyFields) {
    field.hidden = !isQwen || isQwenThinkingOff;
  }

  const deepSeekOnlyFields = document.querySelectorAll('[data-deepseek-only="true"]');
  for (const field of deepSeekOnlyFields) {
    field.hidden = !isDeepSeek;
  }

  updateApiEndpointPreview();
}

function showStatus(text, isError) {
  const stack = document.getElementById('status');
  if (!stack) return;

  const toast = document.createElement('div');
  toast.className = `toast ${isError ? 'error' : 'success'}`;
  toast.style.setProperty('--toast-index', String(stack.children.length));
  toast.setAttribute('role', isError ? 'alert' : 'status');

  const icon = document.createElement('span');
  icon.className = 'toast-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = isError ? '!' : '✓';

  const message = document.createElement('span');
  message.className = 'toast-message';
  message.textContent = text;

  const closeButton = document.createElement('button');
  closeButton.type = 'button';
  closeButton.className = 'toast-close';
  closeButton.setAttribute('aria-label', 'Dismiss notification');
  closeButton.textContent = '×';

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    toast.classList.add('leaving');
    window.setTimeout(() => {
      toast.remove();
      updateToastStack();
    }, 180);
  };

  closeButton.addEventListener('click', dismiss);
  toast.append(icon, message, closeButton);
  stack.prepend(toast);
  updateToastStack();

  window.setTimeout(dismiss, 5000);
}

function updateToastStack() {
  const stack = document.getElementById('status');
  if (!stack) return;
  Array.from(stack.children).forEach((toast, index) => {
    const layer = Math.min(index, 3);
    toast.style.setProperty('--toast-index', String(index));
    toast.style.setProperty('--toast-stack-y', `${layer * 13}px`);
    toast.style.setProperty('--toast-stack-inset', `${layer * 5}px`);
    toast.style.setProperty('--toast-expanded-y', `${index * 58}px`);
  });
}

function setConnectionTestState(state) {
  const result = document.getElementById('connectionTestResult');
  result.className = 'connection-test-result';
  result.removeAttribute('title');
  result.removeAttribute('aria-label');

  if (state === 'success') {
    const message = getTextBundle().status.connectionOk;
    result.classList.add('success');
    result.title = message;
    result.setAttribute('aria-label', message);
  } else if (state === 'failed') {
    const message = getTextBundle().status.connectionFailedPrefix;
    result.classList.add('failed');
    result.title = message;
    result.setAttribute('aria-label', message);
  }
}

function updateApiEndpointPreview() {
  const preview = document.getElementById('apiEndpointPreview');
  if (!preview) return;

  const apiBaseUrl = String(document.getElementById('apiBaseUrl')?.value || '');
  const model = String(document.getElementById('model')?.value || '').trim();
  const apiMode = document.getElementById('apiMode')?.value || DEFAULT_CONFIG_BASE.apiMode;
  preview.classList.remove('invalid');

  if (!apiBaseUrl.trim()) {
    preview.textContent =
      legacyApiRouting && PROVIDER_CONFIG.isQwen(PROVIDER_CONFIG.getProvider(apiMode))
        ? getTextBundle().status.qwenEndpointPreviewEmpty
        : getTextBundle().status.apiEndpointPreviewEmpty;
    return;
  }

  try {
    validateConnectionTestBaseUrl(apiBaseUrl);
    preview.textContent = PROVIDER_CONFIG.buildEndpoint({ apiBaseUrl, model, apiMode, legacyApiRouting });
  } catch (error) {
    preview.classList.add('invalid');
    preview.textContent = String(error?.message || error);
  }
}

function generateUuid() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === 'function') {
    return globalThis.crypto.randomUUID();
  }

  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (ch) => {
    const r = Math.floor(Math.random() * 16);
    const v = ch === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

async function clearRequestCacheStorage() {
  if (!chrome?.storage?.local) return 0;
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter((key) => key.startsWith(REQUEST_CACHE_STORAGE_PREFIX));
  if (!keys.length) return 0;
  await chrome.storage.local.remove(keys);
  return keys.length;
}

async function clearRequestCache() {
  const response = await chrome.runtime
    .sendMessage({
      type: MESSAGE_TYPES.CLEAR_REQUEST_CACHE
    })
    .catch(() => null);
  if (response && response.ok) {
    return Number.isFinite(response.clearedCount) ? response.clearedCount : 0;
  }
  return clearRequestCacheStorage();
}

async function testConnection(config) {
  const apiKey = String(config.apiKey || '').trim();
  const model = String(config.model || '').trim();
  const messages = getTextBundle().status;
  if (!config.apiBaseUrl.trim() || !apiKey || !model) {
    throw new Error(messages.connectionMissingConfig);
  }
  validateConnectionTestBaseUrl(config.apiBaseUrl);
  const apiClient = window.LocalBlockTranslatorApi.createApiClient({
    config: {
      ...config, apiKey, model, googleCacheEnabled: false, providerPrefixCacheEnabled: false, promptCachePrewarmEnabled: false
    },
    getErrorMessage: (error) => String(error?.message || error),
    notify: () => {}
  });
  const segments = [{ id: '1', text: 'Hello' }];
  const output = await apiClient.translate(
    JSON.stringify(segments),
    'Copy the input text into a JSON object of the form {"segments":[{"id":"1","text":"Hello"}]}. Return only JSON.'
  );
  const { parseTranslationResponse, validateTranslationResult } = window.LocalBlockTranslatorProviderResponse;
  try {
    validateTranslationResult(segments, parseTranslationResponse(output));
  } catch (error) {
    throw new Error(messages.connectionInvalidResponse, { cause: error });
  }
}

function validateConnectionTestBaseUrl(apiBaseUrl) {
  let url = null;
  try {
    url = new URL(apiBaseUrl);
  } catch {
    throw new Error(getTextBundle().status.connectionInvalidBaseUrl);
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error(getTextBundle().status.connectionInvalidBaseUrl);
  }
}

async function readSettings() {
  const defaultSettings = getDefaultSettings();
  const [syncStored, localStored] = await Promise.all([
    chrome.storage.sync.get({ settings: defaultSettings }),
    chrome.storage.local.get(RESPONSE_INSTRUCTIONS_STORAGE_KEY)
  ]);
  const storedSettings = syncStored.settings || defaultSettings;
  const storedTranslationConfig = isObjectRecord(storedSettings.translationConfig)
    ? storedSettings.translationConfig
    : {};
  const hasLocalInstructions = Object.prototype.hasOwnProperty.call(
    localStored,
    RESPONSE_INSTRUCTIONS_STORAGE_KEY
  );
  const responseInstructions = hasLocalInstructions
    ? localStored[RESPONSE_INSTRUCTIONS_STORAGE_KEY]
    : storedTranslationConfig.responseInstructions;
  return normalizeSettings({
    ...storedSettings,
    translationConfig: {
      ...storedTranslationConfig,
      responseInstructions:
        typeof responseInstructions === 'string'
          ? responseInstructions
          : defaultSettings.translationConfig.responseInstructions
    }
  });
}

async function persistSettings(settings) {
  const normalized = normalizeSettings(settings);
  await chrome.storage.local.set({
    [RESPONSE_INSTRUCTIONS_STORAGE_KEY]: normalized.translationConfig.responseInstructions
  });
  await chrome.storage.sync.set({ settings: SHARED_CONFIG.createSyncSettings(normalized) });
  return normalized;
}

function populateForm(settings) {
  legacyApiRouting = settings.translationConfig.legacyApiRouting;
  setFieldValue(document.getElementById('enabled'), settings.enabled, 'boolean');
  setFieldValue(document.getElementById('uiTheme'), settings.uiTheme, 'string');

  for (const [key, type] of Object.entries(FIELD_TYPES)) {
    const field = document.getElementById(key);
    if (!field) continue;
    setFieldValue(field, settings.translationConfig[key], type);
  }
  applyReasoningEffortOptions(settings.translationConfig.apiMode, settings.translationConfig.reasoningEffort);

  applyTheme(settings.uiTheme);
  applyApiModeVisibility(settings.translationConfig.apiMode);
  updateSelectionBoxOpacityValue();
}

function updateSelectionBoxOpacityValue() {
  const slider = document.getElementById('selectionBoxOpacity');
  const percentage = `${slider.value}%`;
  slider.setAttribute('aria-valuetext', percentage);
  document.getElementById('selectionBoxOpacityValue').textContent = percentage;
  updateSelectionBoxPreview(document.getElementById('selectionBoxStyle'));
}

function collectFormSettings() {
  const settings = {
    version: SETTINGS_SCHEMA_VERSION,
    enabled: Boolean(document.getElementById('enabled').checked),
    uiTheme: document.getElementById('uiTheme').value,
    translationConfig: { legacyApiRouting }
  };

  for (const [key, type] of Object.entries(FIELD_TYPES)) {
    const field = document.getElementById(key);
    if (!field) continue;
    const value = getValueForField(field, type);
    settings.translationConfig[key] = value;
  }

  return normalizeSettings(settings);
}

function isObjectRecord(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function normalizeImportedSettings(input) {
  if (!isObjectRecord(input)) {
    throw new Error(getTextBundle().status.configImportInvalid);
  }

  if (isObjectRecord(input.translationConfig)) {
    return normalizeSettings(input);
  }

  const hasTranslationConfigFields = Object.keys(FIELD_TYPES).some((key) =>
    Object.prototype.hasOwnProperty.call(input, key)
  );
  if (hasTranslationConfigFields) {
    const currentSettings = collectFormSettings();
    if (Object.hasOwn(input, 'apiMode')) currentSettings.translationConfig.legacyApiRouting = false;
    return normalizeSettings({
      ...currentSettings,
      translationConfig: {
        ...currentSettings.translationConfig,
        ...input
      }
    });
  }

  throw new Error(getTextBundle().status.configImportInvalid);
}

function getConfigExportFileName() {
  const timestamp = new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-');
  return `immersive-translator-lite-config-${timestamp}.json`;
}

function exportConfig() {
  const settings = collectFormSettings();
  const blob = new Blob([`${JSON.stringify(settings, null, 2)}\n`], {
    type: 'application/json'
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = getConfigExportFileName();
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
  showStatus(getTextBundle().status.configExported, false);
}

async function persistImportedSettings(settings) {
  const persistedSettings = await persistSettings(settings);
  populateForm(persistedSettings);
  setConnectionTestState('idle');
  showStatus(getTextBundle().status.configImported, false);
  await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.SETTINGS_UPDATED,
    settings: persistedSettings
  }).catch(() => {});
}

async function importConfigFromFile(file) {
  if (!file) {
    showStatus(getTextBundle().status.configImportCanceled, false);
    return;
  }

  const text = await file.text();
  const parsed = JSON.parse(text);
  const settings = normalizeImportedSettings(parsed);
  await persistImportedSettings(settings);
}

async function saveSettings() {
  const settings = await persistSettings(collectFormSettings());
  applyTheme(settings.uiTheme);
  showStatus(getTextBundle().status.saved, false);
  await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.SETTINGS_UPDATED,
    settings
  }).catch(() => {});
}

async function forceGoogleSyncSettings() {
  const settings = await persistSettings(collectFormSettings());
  applyTheme(settings.uiTheme);
  setConnectionTestState('idle');
  showStatus(getTextBundle().status.googleSyncDone, false);
  await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.SETTINGS_UPDATED,
    settings
  }).catch(() => {});
}

async function resetSettings() {
  const defaults = await persistSettings(getDefaultSettings());
  populateForm(defaults);
  isApiKeyVisible = false;
  document.getElementById('apiKey').type = 'password';
  document.getElementById('toggleApiKey').textContent = getTextBundle().buttons.show;
  showStatus(getTextBundle().status.resetDone, false);
  await chrome.runtime.sendMessage({
    type: MESSAGE_TYPES.SETTINGS_UPDATED,
    settings: defaults
  }).catch(() => {});
}

function bindUI() {
  const saveButton = document.getElementById('saveBtn');

  saveButton.addEventListener('click', async () => {
    try {
      await saveSettings();
    } catch (error) {
      console.error('[LIT Options] save failed:', error);
      showStatus(`${getTextBundle().status.saveFailedPrefix}: ${String(error?.message || error)}`, true);
    }
  });

  document.getElementById('resetBtn').addEventListener('click', async () => {
    const confirmed = await openConfirmDialog(
      getTextBundle().dialogs.resetConfirm,
      getTextBundle().dialogs.resetTitle
    );
    if (!confirmed) {
      return;
    }
    try {
      await resetSettings();
    } catch (error) {
      console.error('[LIT Options] reset failed:', error);
      showStatus(`${getTextBundle().status.saveFailedPrefix}: ${String(error?.message || error)}`, true);
    }
  });

  document.getElementById('importConfigBtn').addEventListener('click', async () => {
    const text = getTextBundle();
    const confirmed = await openConfirmDialog(
      text.dialogs.importConfirm,
      text.dialogs.importTitle,
      text.buttons.confirmImport
    );
    if (!confirmed) {
      return;
    }
    document.getElementById('importConfigInput').click();
  });

  document.getElementById('importConfigInput').addEventListener('change', async (event) => {
    const input = event.target;
    const file = input.files?.[0] || null;
    input.value = '';
    if (!file) {
      return;
    }

    try {
      await importConfigFromFile(file);
    } catch (error) {
      console.error('[LIT Options] import config failed:', error);
      showStatus(`${getTextBundle().status.configImportFailedPrefix}: ${String(error?.message || error)}`, true);
    }
  });

  document.getElementById('exportConfigBtn').addEventListener('click', () => {
    try {
      exportConfig();
    } catch (error) {
      console.error('[LIT Options] export config failed:', error);
      showStatus(`${getTextBundle().status.configExportFailedPrefix}: ${String(error?.message || error)}`, true);
    }
  });

  document.getElementById('googleSyncBtn').addEventListener('click', async () => {
    const button = document.getElementById('googleSyncBtn');
    const text = getTextBundle();
    button.disabled = true;
    button.textContent = text.buttons.syncing;

    try {
      await forceGoogleSyncSettings();
    } catch (error) {
      console.error('[LIT Options] Google Sync failed:', error);
      showStatus(`${text.status.googleSyncFailedPrefix}: ${String(error?.message || error)}`, true);
    } finally {
      button.disabled = false;
      button.textContent = getTextBundle().buttons.googleSync;
    }
  });

  document.getElementById('toggleApiKey').addEventListener('click', () => {
    const input = document.getElementById('apiKey');
    const button = document.getElementById('toggleApiKey');
    const reveal = input.type === 'password';
    input.type = reveal ? 'text' : 'password';
    isApiKeyVisible = reveal;
    button.textContent = reveal ? getTextBundle().buttons.hide : getTextBundle().buttons.show;
  });

  document.getElementById('generatePromptCacheKey').addEventListener('click', () => {
    const input = document.getElementById('promptCacheKey');
    input.value = generateUuid();
  });

  document.getElementById('generatePromptCacheKeyPlaceholder').addEventListener('click', () => {
    const input = document.getElementById('promptCacheKeyPlaceholder');
    input.value = generateUuid();
  });

  document.getElementById('testConnectionBtn').addEventListener('click', async () => {
    const button = document.getElementById('testConnectionBtn');
    const text = getTextBundle();
    setConnectionTestState('idle');
    button.disabled = true;
    button.textContent = text.buttons.testingConnection;

    try {
      await testConnection(collectFormSettings().translationConfig);
      setConnectionTestState('success');
      showStatus(text.status.connectionOk, false);
    } catch (error) {
      console.error('[LIT Options] connection test failed:', error);
      setConnectionTestState('failed');
      showStatus(`${text.status.connectionFailedPrefix}: ${String(error?.message || error)}`, true);
    } finally {
      button.disabled = false;
      button.textContent = getTextBundle().buttons.testConnection;
    }
  });

  for (const fieldId of ['apiBaseUrl', 'apiKey', 'model', 'temperature', 'maxOutputTokens']) {
    document.getElementById(fieldId).addEventListener('input', () => {
      setConnectionTestState('idle');
      if (fieldId === 'model') {
        updatePrefixCacheVisibility(PROVIDER_CONFIG.getProvider(document.getElementById('apiMode').value));
      }
      if (fieldId === 'apiBaseUrl' || fieldId === 'model') {
        updateApiEndpointPreview();
      }
    });
  }
  for (const fieldId of ['reasoningEffort', 'deepSeekThinkingEnabled', 'qwenThinkingEnabled']) {
    document.getElementById(fieldId).addEventListener('change', () => {
      applyApiModeVisibility(document.getElementById('apiMode').value);
      setConnectionTestState('idle');
    });
  }

  document.getElementById('cleanRequestCache').addEventListener('click', async () => {
    const confirmed = await openConfirmDialog(
      getTextBundle().dialogs.cleanCacheConfirm,
      getTextBundle().dialogs.cleanCacheTitle
    );
    if (!confirmed) {
      return;
    }
    try {
      const clearedCount = await clearRequestCache();
      showStatus(`${getTextBundle().status.cacheCleared} (${clearedCount})`, false);
    } catch (error) {
      console.error('[LIT Options] clear request cache failed:', error);
      showStatus(`${getTextBundle().status.cacheClearFailedPrefix}: ${String(error?.message || error)}`, true);
    }
  });

  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape') {
      closeOtherCustomSelects(null);
      return;
    }

    if (event.isComposing) return;
    if (event.key.toLowerCase() !== 's') return;
    if (!event.ctrlKey && !event.metaKey) return;

    event.preventDefault();
    saveButton.click();
  });

  document.addEventListener('click', (event) => {
    if (event.target.closest('.custom-select')) return;
    closeOtherCustomSelects(null);
  });

  document.getElementById('uiTheme').addEventListener('change', (event) => {
    applyTheme(event.target.value);
  });

  document.getElementById('apiMode').addEventListener('change', (event) => {
    legacyApiRouting = false;
    applyApiModeVisibility(event.target.value);
    setConnectionTestState('idle');
  });
  const opacitySlider = document.getElementById('selectionBoxOpacity');
  opacitySlider.addEventListener('input', updateSelectionBoxOpacityValue);
  opacitySlider.addEventListener('pointerdown', () => opacitySlider.classList.add('pointer-focused'));
  for (const event of ['keydown', 'blur']) {
    opacitySlider.addEventListener(event, () => opacitySlider.classList.remove('pointer-focused'));
  }

  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
    const mode = document.getElementById('uiTheme').value;
    if (mode === 'system') {
      applyTheme('system');
    }
  });
}

async function init() {
  currentLocale = detectLocale();
  applyTouchSettingsVisibility(detectMobileDevice());
  applyI18n();
  enhanceSelects();
  enhanceTextareas();
  bindUI();
  const settings = await readSettings();
  populateForm(settings);
}

init().catch((error) => {
  console.error('[LIT Options] init failed:', error);
  showStatus(`${getTextBundle().status.initFailedPrefix}: ${String(error?.message || error)}`, true);
});
