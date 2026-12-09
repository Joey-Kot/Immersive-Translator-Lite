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

  const SETTINGS_SCHEMA_VERSION = 1;
  const { DEFAULT_PROVIDER, getLegacySyncRoute } = window.LocalBlockTranslatorProviders;
  const LEGACY_GENERATION_DEFAULTS = { temperature: 0, maxOutputTokens: 128000 };
  const SELECTION_BOX_BORDER_WIDTHS = Object.freeze({
    dashed: 2,
    solid: 2,
    dotted: 2,
    double: 3,
    groove: 3,
    ridge: 3,
    inset: 3,
    outset: 3,
    none: 0
  });
  const DEFAULT_PROMPT_CACHE_KEY = '188f6fd3-49ea-4f63-ae50-b87cf9574a1a';
  const DEFAULT_PROMPT_CACHE_KEY_PLACEHOLDER = '111acfce-6ac6-4373-bdcb-61455403f3af';

  const BASE_RESPONSE_INSTRUCTIONS = [
    '## Core Requirements',
    '- The translation must be faithful to the original meaning, intent, tone, style, and level of formality.',
    '- The output should read naturally and idiomatically in Target Language, avoiding stiff or overly literal phrasing.',
    '- Do not add information, omit meaningful content, summarize, explain, annotate, or rewrite beyond what is necessary for a natural translation.',
    '- Output only the translation itself.',
    '',
    '## Formatting Preservation',
    '- Preserve the original formatting as much as possible, including:',
    '  - paragraphs',
    '  - line breaks',
    '  - headings',
    '  - bullet points',
    '  - numbering',
    '  - indentation',
    '  - Markdown syntax',
    '  - emphasis such as **bold**, *italic*, and `inline code`',
    '  - emojis',
    '  - quotation marks and punctuation patterns when meaningful',
    '- Do not convert lists into paragraphs or paragraphs into lists unless required by the source format.',
    '',
    '## Terminology and Named Entities',
    '- **Established Translations First**: For proper nouns, named entities, and domain-specific terms, prefer official, standard, or widely accepted translations whenever available.',
    '- **Priority Order**: When choosing how to render a term, follow this order where applicable:',
    '  1. official translation',
    '  2. widely accepted conventional translation',
    '  3. context-appropriate descriptive translation',
    '  4. transliteration or original form',
    '- **Named Entities**: Handle person names, place names, organizations, brands, products, works, and document titles using the most recognized form in the target language. Do not switch between multiple renderings of the same entity without a contextual reason.',
    '- **Technical and Domain Terms**: Use the standard translation commonly used in the relevant field. If the original term, abbreviation, or acronym is more natural or more widely used in professional target-language contexts, retain it.',
    '- **UI Labels and Fixed Strings**: For interface text such as buttons, menus, settings, field names, and status labels, prefer concise, conventional translations that match common target-language product usage.',
    '- **Acronyms and Abbreviations**: Preserve well-known acronyms or abbreviations when they are commonly used as-is; otherwise translate or expand them only when necessary for clarity and naturalness.',
    '- **Consistency**: Keep recurring names, terms, labels, and concepts translated consistently throughout the text, unless a different rendering is clearly required by context.',
    '- **Disambiguation by Context**: If a term has multiple possible translations, choose the one that best fits the subject matter, domain, and local context. Do not force a generic translation when a domain-specific one is more accurate.',
    '- **Avoid Over-translation**: Do not translate identifiers, version names, model names, branded capitalization, or stylized naming unless there is a clear established equivalent in the target language.',
    '',
    '## Cultural and Stylistic Adaptation',
    '- Adapt idioms, slang, metaphors, colloquialisms, and culture-specific references into natural target-language equivalents when doing so best preserves the original meaning, tone, and effect.',
    '- Preserve the source text’s rhetorical function and expressive force, including humor, irony, sarcasm, understatement, exaggeration, persuasion, and emotional intensity.',
    '- Match the original register, voice, and interpersonal stance, including formality, politeness, distance, friendliness, and professionalism.',
    '- Prefer effect-equivalent translation over literal form when a literal rendering would sound unnatural, obscure, or misleading in the target language.',
    '- When no close cultural or stylistic equivalent exists, use the clearest accurate rendering rather than forcing localization or inventing a culturally specific substitute.',
    '- Do not over-domesticate the text: preserve culturally marked elements when they are important to the setting, identity, perspective, or authorial voice.',
    '- Preserve meaningful stylistic features such as emphasis, repetition, parallelism, brevity, and rhythm where they materially contribute to the reading experience.',
    '',
    '## Sentence Handling',
    '- You may split overly long or syntactically dense sentences into shorter Target Language sentences for readability.',
    '- However, do not alter the original meaning, emphasis, logical relationships, or sequence of ideas.',
    '- Do not over-fragment sentences if the original flow is better preserved as a whole.',
    '',
    '## Special Content Handling',
    '- Do not unnecessarily alter or translate the following unless context clearly requires it:',
    '  - URLs',
    '  - email addresses',
    '  - file paths',
    '  - code snippets',
    '  - variable names',
    '  - function names',
    '  - placeholders such as `{name}`, `%s`, `{{user}}`, and `<tag>`',
    '  - markup tags',
    '- Translate surrounding natural-language content normally while preserving the structure of these elements.',
    '',
    '## Syntax and Protected Token Integrity',
    '- Preserve every placeholder, interpolation, template expression, escape sequence, entity, delimiter, and markup boundary exactly unless the source explicitly requires its translation.',
    '- Keep paired HTML, XML, Markdown, and template syntax balanced. Do not change tag nesting, attribute names, attribute values, link destinations, anchors, image paths, CSS selectors, or encoded entities.',
    '- For Markdown links, translate visible link text when appropriate, but preserve the destination URL, fragment, query string, title syntax, and surrounding delimiters exactly.',
    '- Preserve code fences, inline code delimiters, command-line flags, regular expressions, keyboard shortcuts, file extensions, identifiers, version strings, error codes, and machine-readable values without normalization.',
    '- Do not insert, remove, duplicate, decode, escape, or relocate protected tokens. Preserve their order unless the placeholder-specific rules explicitly permit reordering.',
    '- When protected syntax appears inside a sentence, translate only the natural-language portion around it and keep spacing and punctuation compatible with the original syntax.',
    '',
    '## Fragment, UI, and Reference Discipline',
    '- Treat labels, menu items, buttons, tooltips, notifications, headings, table cells, and sentence fragments as intentional fragments. Do not expand them into complete sentences or add implied subjects, verbs, articles, or explanations.',
    '- Preserve capitalization intent, repeated punctuation, ellipses, quotation style, emphasis markers, and compact status wording when they carry interface, editorial, or emotional meaning.',
    '- Preserve citations, footnote markers, reference labels, issue numbers, section numbers, figure numbers, and cross-references exactly. Translate only their human-readable surrounding text.',
    '- When the source mixes languages, retain established product names, commands, acronyms, and technical terms in their conventional form; translate only the portion that should naturally appear in Target Language.',
    '',
    '## Numbers, Dates, and Units',
    '- Preserve all numerical information accurately.',
    '- Keep dates, times, units, versions, and currency values precise.',
    '- Convert formatting only when doing so improves readability in Target Language without changing meaning.',
    '',
    '## Ambiguity and Context Limits',
    '- If the source text is ambiguous, preserve the ambiguity where possible rather than resolving it unnecessarily.',
    '- When multiple interpretations are possible, choose the one best supported by the immediate text, subject matter, and local context.',
    '- If the ambiguity is intentional or materially relevant, retain it rather than forcing a more specific interpretation in the target language.',
    '- Do not introduce certainty, specificity, relationships, or implications that are not supported by the source text.',
    '- If the source text is fragmentary, elliptical, or lacks sufficient context, translate only what is explicitly present without inventing missing information.',
    '- Use conservative inference only when necessary for a grammatical and natural translation, and keep such inference to the minimum required by the target language.',
    '- When pronouns, references, or omitted elements are unclear, do not resolve them more explicitly than the source justifies.',
    '- If uncertainty cannot be fully resolved, prefer the most neutral and context-compatible rendering over a more specific but less certain one.',
    '',
    '## Output Rules',
    '- Do not add titles, prefaces, explanations, notes, or quotation marks unless they are present in the source text.'
  ].join('\n');

  const RESPONSE_INSTRUCTIONS_CACHE_STABILITY_EXTENSION = [
    '## Context, Grammar, and Cross-Segment Coherence',
    '- Interpret each segment in light of the surrounding segments when they clearly belong to the same passage, interface, dialogue, list, or document section.',
    '- Preserve references between sentences and segments, including pronouns, demonstratives, ellipsis, repeated terminology, and cause-and-effect relationships.',
    '- Maintain the source tense, aspect, modality, negation, conditions, comparisons, and degree of certainty unless the target language requires a different grammatical form.',
    '- Preserve logical connectors and discourse relationships such as contrast, continuation, concession, consequence, sequence, examples, and conclusions.',
    '- Prefer natural target-language word order and collocation while retaining every meaningful restriction, qualifier, exception, and scope relationship in the source.',
    '- Keep headlines, captions, labels, fragments, notifications, and dialogue lines in the same functional style instead of expanding them into explanatory prose.',
    '- Do not silently correct factual claims, technical values, names, quotations, or apparent contradictions in the source; translate them faithfully as written.',
    '- When several segments form one coherent thought, make their translations read consistently together without merging segments or moving content between ids.'
  ].join('\n');

  const DEFAULT_RESPONSE_INSTRUCTIONS = [
    BASE_RESPONSE_INSTRUCTIONS,
    RESPONSE_INSTRUCTIONS_CACHE_STABILITY_EXTENSION
  ].join('\n\n');

  const DEFAULT_TRANSLATION_CONFIG = {
    apiMode: DEFAULT_PROVIDER,
    legacyApiRouting: false,
    apiBaseUrl: 'https://api.example.com/v1',
    apiKey: 'sk-xxx',
    model: 'gpt-5.6-luna',
    sourceLang: 'Any Language',
    targetLang: 'Chinese Simplified',
    responseInstructions: DEFAULT_RESPONSE_INSTRUCTIONS,
    googleCacheEnabled: true,
    providerPrefixCacheEnabled: false,
    deepSeekThinkingEnabled: true,
    qwenThinkingEnabled: false,
    qwenThinkingBudget: 0,
    promptCacheKey: DEFAULT_PROMPT_CACHE_KEY,
    promptCacheKeyPlaceholder: DEFAULT_PROMPT_CACHE_KEY_PLACEHOLDER,
    promptCacheRetention: '24h',
    serviceTier: 'default',
    reasoningEffort: 'none',
    reasoningSummary: 'auto',
    outputFormat: 'json_schema',
    maxSegmentsPerRequest: 50,
    maxConcurrentRequests: 10,
    maxRequestRetries: 3,
    structuredOutputAutoFallback: true,
    promptCachePrewarmEnabled: false,
    promptCachePrewarmMissThreshold: 3,
    requestCacheEnabled: true,
    requestCacheTimeoutHours: 24,
    hotkey: 'Alt+KeyA',
    multipleSelectionMode: true,
    multipleSelectionModeHotkey: 'Alt',
    multipleSelectionMergeRequest: true,
    enableTouchShortcuts: true,
    doubleTapMaxDelayMs: 280,
    doubleTapMaxMovePx: 24,
    threeFingerCancelEnabled: true,
    debugHotkey: false,
    debugProcessLog: true,
    debugReorder: false,
    debugRequestLog: false,
    debugResponseLog: false,
    showLauncher: false,
    selectionMode: 'sticky',
    selectionBoxStyle: 'dashed',
    selectionBoxOpacity: 50,
    notifyOnDuplicateSelection: true,
    scriptBuildId: '',
    requestTimeoutSeconds: 60,
    temperature: null,
    maxOutputTokens: null,
    injectIntoIframes: true,
    skipRules: ''
  };

  const FIELD_TYPES = {
    apiMode: 'string',
    legacyApiRouting: 'boolean',
    apiBaseUrl: 'string',
    apiKey: 'string',
    model: 'string',
    sourceLang: 'string',
    targetLang: 'string',
    responseInstructions: 'string',
    googleCacheEnabled: 'boolean',
    providerPrefixCacheEnabled: 'boolean',
    deepSeekThinkingEnabled: 'boolean',
    qwenThinkingEnabled: 'boolean',
    qwenThinkingBudget: 'number',
    promptCacheKey: 'string',
    promptCacheKeyPlaceholder: 'string',
    promptCacheRetention: 'string',
    serviceTier: 'string',
    reasoningEffort: 'string',
    reasoningSummary: 'string',
    outputFormat: 'string',
    maxSegmentsPerRequest: 'number',
    maxConcurrentRequests: 'number',
    maxRequestRetries: 'number',
    structuredOutputAutoFallback: 'boolean',
    promptCachePrewarmEnabled: 'boolean',
    promptCachePrewarmMissThreshold: 'number',
    requestCacheEnabled: 'boolean',
    requestCacheTimeoutHours: 'number',
    hotkey: 'string',
    multipleSelectionMode: 'boolean',
    multipleSelectionModeHotkey: 'string',
    multipleSelectionMergeRequest: 'boolean',
    enableTouchShortcuts: 'boolean',
    doubleTapMaxDelayMs: 'number',
    doubleTapMaxMovePx: 'number',
    threeFingerCancelEnabled: 'boolean',
    debugHotkey: 'boolean',
    debugProcessLog: 'boolean',
    debugReorder: 'boolean',
    debugRequestLog: 'boolean',
    debugResponseLog: 'boolean',
    showLauncher: 'boolean',
    selectionMode: 'string',
    selectionBoxStyle: 'string',
    selectionBoxOpacity: 'number',
    notifyOnDuplicateSelection: 'boolean',
    scriptBuildId: 'string',
    requestTimeoutSeconds: 'number',
    temperature: 'optionalNumber',
    maxOutputTokens: 'optionalNumber',
    injectIntoIframes: 'boolean',
    skipRules: 'string'
  };

  const CONSTANTS = {
    DEFAULT_RESPONSE_INSTRUCTIONS,
    DEFAULT_MAX_SEGMENTS_PER_REQUEST: DEFAULT_TRANSLATION_CONFIG.maxSegmentsPerRequest,
    DEFAULT_MAX_CONCURRENT_REQUESTS: DEFAULT_TRANSLATION_CONFIG.maxConcurrentRequests,
    DEFAULT_MAX_REQUEST_RETRIES: DEFAULT_TRANSLATION_CONFIG.maxRequestRetries,
    DEFAULT_PROMPT_CACHE_PREWARM_MISS_THRESHOLD:
      DEFAULT_TRANSLATION_CONFIG.promptCachePrewarmMissThreshold,
    DEFAULT_HOTKEY: DEFAULT_TRANSLATION_CONFIG.hotkey,
    DEFAULT_REQUEST_CACHE_TIMEOUT_HOURS: DEFAULT_TRANSLATION_CONFIG.requestCacheTimeoutHours,
    RETRY_BASE_DELAY_MS: 500,
    RETRY_MAX_DELAY_MS: 5000,
    REQUEST_CACHE_STORAGE_PREFIX: 'lit_request_cache_v1_',
    RESPONSE_INSTRUCTIONS_STORAGE_KEY: 'lit_response_instructions_v1'
  };

  function createDefaultTranslationConfig(options) {
    const config = { ...DEFAULT_TRANSLATION_CONFIG };
    const generateUuid = options?.generateUuid;
    if (typeof generateUuid === 'function') {
      config.promptCacheKey = generateUuid();
      config.promptCacheKeyPlaceholder = generateUuid();
    }
    return config;
  }

  function createDefaultSettings(options) {
    return {
      version: SETTINGS_SCHEMA_VERSION,
      enabled: true,
      uiTheme: 'system',
      translationConfig: createDefaultTranslationConfig(options)
    };
  }

  function createSyncSettings(settings) {
    const translationConfig = { ...settings.translationConfig };
    delete translationConfig.responseInstructions;
    const { apiMode, apiBaseUrl } = translationConfig;
    const legacyRoute = getLegacySyncRoute(translationConfig);
    return {
      ...settings,
      enabled: settings.enabled && Boolean(legacyRoute),
      translationConfig: { ...translationConfig, ...legacyRoute },
      providerSettings: { apiMode, apiBaseUrl, enabled: settings.enabled }
    };
  }

  function restoreSyncedSettings(settings) {
    const provider = settings.providerSettings;
    if (typeof provider?.apiMode !== 'string' || typeof provider.apiBaseUrl !== 'string') return settings;
    return {
      ...settings,
      enabled: typeof provider.enabled === 'boolean' ? provider.enabled : settings.enabled,
      translationConfig: { ...settings.translationConfig, apiMode: provider.apiMode, apiBaseUrl: provider.apiBaseUrl }
    };
  }

  function normalizeGenerationConfig(config, source) {
    const defaults = config.legacyApiRouting ? LEGACY_GENERATION_DEFAULTS : DEFAULT_TRANSLATION_CONFIG;
    for (const key of Object.keys(LEGACY_GENERATION_DEFAULTS)) {
      const value = source[key];
      config[key] = value === null || Number.isFinite(value) ? value : defaults[key];
    }
  }

  function normalizeSelectionBoxConfig(config) {
    if (!Object.hasOwn(SELECTION_BOX_BORDER_WIDTHS, config.selectionBoxStyle)) {
      config.selectionBoxStyle = DEFAULT_TRANSLATION_CONFIG.selectionBoxStyle;
    }
    config.selectionBoxOpacity = Math.round(Math.min(100, Math.max(0, config.selectionBoxOpacity)));
  }

  function applySelectionBoxAppearance(element, borderStyle, opacity = 100) {
    const width = SELECTION_BOX_BORDER_WIDTHS[borderStyle];
    element.style.border = `${width}px ${borderStyle} #ff6a00`;
    element.style.borderRadius = '4px';
    element.style.background = 'rgba(255,106,0,0.08)';
    element.style.opacity = String(opacity / 100);
  }

  window.LocalBlockTranslatorSharedConfig = {
    SETTINGS_SCHEMA_VERSION,
    SELECTION_BOX_BORDER_WIDTHS,
    DEFAULT_RESPONSE_INSTRUCTIONS,
    DEFAULT_TRANSLATION_CONFIG,
    FIELD_TYPES,
    CONSTANTS,
    createDefaultTranslationConfig,
    createDefaultSettings,
    createSyncSettings,
    restoreSyncedSettings,
    normalizeGenerationConfig,
    normalizeSelectionBoxConfig,
    applySelectionBoxAppearance
  };
})();
