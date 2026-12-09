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

const MESSAGE_TYPES = {
  TOGGLE_SELECTION_MODE: 'TOGGLE_SELECTION_MODE',
  SETTINGS_UPDATED: 'SETTINGS_UPDATED',
  PING_FRAME_STATUS: 'PING_FRAME_STATUS',
  FRAME_READY: 'FRAME_READY',
  CLEAR_REQUEST_CACHE: 'CLEAR_REQUEST_CACHE',
  API_REQUEST: 'API_REQUEST',
  PROVIDER_PREFIX_CACHE: 'PROVIDER_PREFIX_CACHE'
};
const REQUEST_CACHE_STORAGE_PREFIX = 'lit_request_cache_v1_';
const API_REQUEST_TIMEOUT_MS = 120 * 1000;
const PREFIX_CACHE_EXPIRY_MARGIN_MS = 60 * 1000;
const PREFIX_CACHE_REJECTION_RETRY_MS = 5 * 60 * 1000;
const PREFIX_CACHE_TEMPORARY_RETRY_MS = 30 * 1000;
const prefixCacheOperations = new Map();

async function sendToggleToAllFrames(tabId) {
  let frames = [];
  try {
    frames = await chrome.webNavigation.getAllFrames({ tabId });
  } catch (error) {
    console.warn('[LIT Background] getAllFrames failed:', error);
  }

  if (!frames.length) {
    try {
      await chrome.tabs.sendMessage(tabId, { type: MESSAGE_TYPES.TOGGLE_SELECTION_MODE });
    } catch (error) {
      console.warn('[LIT Background] sendMessage fallback failed:', error);
    }
    return;
  }

  await Promise.all(
    frames.map(async (frame) => {
      try {
        await chrome.tabs.sendMessage(tabId, { type: MESSAGE_TYPES.TOGGLE_SELECTION_MODE }, { frameId: frame.frameId });
      } catch (error) {
        console.debug(`[LIT Background] frame ${frame.frameId} ignored:`, error?.message || error);
      }
    })
  );
}

async function broadcastMessageToAllFrames(message) {
  let tabs = [];
  try {
    tabs = await chrome.tabs.query({});
  } catch (error) {
    console.warn('[LIT Background] tabs.query failed:', error);
    return;
  }

  await Promise.all(
    tabs.map(async (tab) => {
      if (!tab?.id) return;

      let frames = [];
      try {
        frames = await chrome.webNavigation.getAllFrames({ tabId: tab.id });
      } catch (error) {
        console.debug('[LIT Background] getAllFrames failed in broadcast:', error?.message || error);
      }

      if (!frames.length) {
        try {
          await chrome.tabs.sendMessage(tab.id, message);
        } catch (_) {}
        return;
      }

      await Promise.all(
        frames.map(async (frame) => {
          try {
            await chrome.tabs.sendMessage(tab.id, message, { frameId: frame.frameId });
          } catch (_) {}
        })
      );
    })
  );
}

async function clearRequestCacheStorage() {
  if (!chrome?.storage?.local) return 0;
  const all = await chrome.storage.local.get(null);
  const keys = Object.keys(all).filter((key) => key.startsWith(REQUEST_CACHE_STORAGE_PREFIX));
  if (!keys.length) return 0;
  await chrome.storage.local.remove(keys);
  return keys.length;
}

function validateApiRequestPayload(payload) {
  if (!payload || typeof payload !== 'object') {
    throw new Error('Invalid API request payload');
  }

  const endpoint = String(payload.endpoint || '').trim();
  let url = null;
  try {
    url = new URL(endpoint);
  } catch {
    throw new Error('Invalid API endpoint URL');
  }

  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('API endpoint must use http or https');
  }

  const method = String(payload.method || 'POST').toUpperCase();
  if (!['GET', 'POST'].includes(method)) {
    throw new Error(`Unsupported API request method: ${method}`);
  }

  const headers = payload.headers && typeof payload.headers === 'object' ? payload.headers : {};
  const sanitizedHeaders = {};
  for (const [key, value] of Object.entries(headers)) {
    if (typeof key !== 'string' || !key.trim()) continue;
    if (typeof value === 'undefined' || value === null) continue;
    sanitizedHeaders[key] = String(value);
  }

  const timeoutMs = Number.isFinite(payload.timeoutMs) && payload.timeoutMs > 0
    ? Math.min(payload.timeoutMs, API_REQUEST_TIMEOUT_MS)
    : API_REQUEST_TIMEOUT_MS;

  return {
    endpoint: url.href,
    method,
    headers: sanitizedHeaders,
    body: typeof payload.body === 'undefined' ? undefined : payload.body,
    timeoutMs
  };
}

async function proxyApiRequest(payload) {
  const request = validateApiRequestPayload(payload);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), request.timeoutMs);

  try {
    const fetchOptions = {
      method: request.method,
      headers: request.headers,
      signal: controller.signal
    };

    if (request.method !== 'GET' && typeof request.body !== 'undefined') {
      fetchOptions.body = typeof request.body === 'string' ? request.body : JSON.stringify(request.body);
    }

    const response = await fetch(request.endpoint, fetchOptions);
    const responseText = await response.text();
    let json = null;
    let jsonParseError = '';
    if (responseText) {
      try {
        json = JSON.parse(responseText);
      } catch (error) {
        jsonParseError = String(error?.message || error);
      }
    }

    return {
      ok: true,
      response: {
        ok: response.ok,
        status: response.status,
        statusText: response.statusText,
        headers: Object.fromEntries(response.headers.entries()),
        text: responseText,
        json,
        jsonParseError
      }
    };
  } catch (error) {
    return {
      ok: false,
      error: error?.name === 'AbortError'
        ? `API request timed out after ${Math.round(request.timeoutMs / 1000)}s`
        : String(error?.message || error)
    };
  } finally {
    clearTimeout(timer);
  }
}

function isPrefixCacheName(kind, name) {
  if (typeof name !== 'string') return false;
  switch (kind) {
    case 'gemini':
      return /^cachedContents\/[^/]+$/.test(name);
    case 'vertex':
      return /^projects\/[^/]+\/locations\/[^/]+\/cachedContents\/[^/]+$/.test(name);
    case 'qianfan':
      return /^cache-[\w-]+$/.test(name);
    default:
      return false;
  }
}

async function getPrefixCacheKey(kind, request) {
  // Vertex authorizes each use through IAM, including after an OAuth token refresh.
  const credential = kind === 'vertex' ? null : request.headers.Authorization ?? request.headers['x-goog-api-key'];
  const data = new TextEncoder().encode(JSON.stringify([kind, request.endpoint, request.body, credential]));
  const digest = await crypto.subtle.digest('SHA-256', data);
  return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function runPrefixCacheOperation(payload) {
  const { kind, action } = payload;
  const requestedAt = Date.now();
  if (!['gemini', 'vertex', 'qianfan'].includes(kind) || !['resolve', 'invalidate', 'suppress', 'touch'].includes(action)) {
    throw new Error('Invalid provider prefix cache operation.');
  }
  const key = action === 'resolve' ? await getPrefixCacheKey(kind, payload.request) : payload.key;
  if (!/^[a-f\d]{64}$/i.test(key)) {
    throw new Error('Invalid provider prefix cache key.');
  }
  const prefix = kind === 'gemini' ? 'lit_google_system_cache_v1_' : 'lit_provider_prefix_cache_v1_';
  const storageKey = prefix + key;
  // Serialize cache creation and updates across tabs and frames.
  const previous = prefixCacheOperations.get(storageKey) ?? Promise.resolve();
  const next = previous.catch(() => {}).then(async () => {
    const record = (await chrome.storage.local.get(storageKey))[storageKey];
    if (action === 'resolve') return { ...await resolvePrefixCache(storageKey, record, payload), key };
    if (!record || record.name !== payload.name) return { ok: true };

    if (action === 'suppress') {
      const retryAfter = requestedAt + PREFIX_CACHE_REJECTION_RETRY_MS;
      await chrome.storage.local.set({ [storageKey]: { ...record, retryAfter } });
    } else if (action === 'invalidate') {
      // Allow one immediate replacement for a missing cache before backing off.
      const delay = PREFIX_CACHE_REJECTION_RETRY_MS;
      const recentRejection = record.rejectedAt > requestedAt - delay;
      const replacement = recentRejection
        ? { retryAfter: Math.max(record.expiresAt, requestedAt + delay) }
        : { rejectedAt: requestedAt };
      await chrome.storage.local.set({ [storageKey]: replacement });
    } else if (action === 'touch' && kind === 'qianfan' && Number.isFinite(record.ttlMs)) {
      const expiresAt = requestedAt + record.ttlMs;
      if (expiresAt > record.expiresAt) await chrome.storage.local.set({ [storageKey]: { ...record, expiresAt } });
    }
    return { ok: true };
  });
  prefixCacheOperations.set(storageKey, next);
  return next.finally(() => {
    if (prefixCacheOperations.get(storageKey) === next) prefixCacheOperations.delete(storageKey);
  });
}

async function resolvePrefixCache(storageKey, record, payload) {
  const { kind, request, ttlSeconds } = payload;
  const now = Date.now();
  if (record?.retryAfter > now) return { ok: true, name: null };
  const expiryMargin = Math.min(PREFIX_CACHE_EXPIRY_MARGIN_MS, (record?.ttlMs ?? 3600 * 1000) / 10);
  if (isPrefixCacheName(kind, record?.name) && record.expiresAt > now + expiryMargin) {
    return { ok: true, name: record.name };
  }

  const result = await proxyApiRequest(request);
  if (!result.ok) {
    await chrome.storage.local.set({ [storageKey]: { retryAfter: Date.now() + PREFIX_CACHE_TEMPORARY_RETRY_MS } });
    return result;
  }
  const { response } = result;
  if (!response.ok) {
    const status = response.status;
    const retryDelay = [400, 403, 404, 422].includes(status) ? PREFIX_CACHE_REJECTION_RETRY_MS : PREFIX_CACHE_TEMPORARY_RETRY_MS;
    await chrome.storage.local.set({ [storageKey]: { retryAfter: Date.now() + retryDelay } });
    return { ok: false, error: `Prefix cache HTTP ${status}: ${response.text.slice(0, 300)}` };
  }

  const data = response.json;
  const name = kind === 'qianfan' ? data?.id : data?.name;
  if (!isPrefixCacheName(kind, name)) {
    await chrome.storage.local.set({ [storageKey]: { retryAfter: Date.now() + PREFIX_CACHE_REJECTION_RETRY_MS } });
    return { ok: false, error: 'Prefix cache response missing a resource name.' };
  }
  const ttl = Number(kind === 'qianfan' ? (data.ttl ?? ttlSeconds) : ttlSeconds);
  const ttlMs = Number.isFinite(ttl) && ttl > 0 ? ttl * 1000 : 3600 * 1000;
  const serverExpiry = Date.parse(data.expireTime);
  const expiresAt = Number.isFinite(serverExpiry) ? serverExpiry : now + ttlMs;
  const entry = { name, expiresAt, ttlMs };
  if (record?.rejectedAt > now - PREFIX_CACHE_REJECTION_RETRY_MS) entry.rejectedAt = record.rejectedAt;
  await chrome.storage.local.set({ [storageKey]: entry });
  return { ok: true, name };
}

chrome.action.onClicked.addListener(async (tab) => {
  if (!tab?.id) return;
  await sendToggleToAllFrames(tab.id);
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || typeof message !== 'object') return;

  if (message.type === MESSAGE_TYPES.FRAME_READY) {
    const tabId = sender?.tab?.id;
    const frameId = sender?.frameId;
    console.info(
      `[LIT Background] frame ready tab=${tabId ?? 'n/a'} frame=${frameId ?? 'n/a'} top=${Boolean(message.isTopFrame)} url=${String(message.frameUrl || '')}`
    );
    return;
  }

  if (message.type === MESSAGE_TYPES.SETTINGS_UPDATED) {
    sendResponse({ ok: true });
    return;
  }

  if (message.type === MESSAGE_TYPES.CLEAR_REQUEST_CACHE) {
    (async () => {
      const clearedCount = await clearRequestCacheStorage();
      await broadcastMessageToAllFrames({ type: MESSAGE_TYPES.CLEAR_REQUEST_CACHE });
      sendResponse({ ok: true, clearedCount });
    })().catch((error) => {
      console.error('[LIT Background] clear cache failed:', error);
      sendResponse({ ok: false, error: String(error?.message || error) });
    });
    return true;
  }

  if (message.type === MESSAGE_TYPES.API_REQUEST) {
    proxyApiRequest(message.payload)
      .then(sendResponse)
      .catch((error) => {
        console.error('[LIT Background] API proxy failed:', error);
        sendResponse({ ok: false, error: String(error?.message || error) });
      });
    return true;
  }
  if (message.type === MESSAGE_TYPES.PROVIDER_PREFIX_CACHE) {
    Promise.resolve()
      .then(() => runPrefixCacheOperation(message.payload))
      .then(sendResponse)
      .catch((error) => sendResponse({ ok: false, error: String(error?.message || error) }));
    return true;
  }
});
