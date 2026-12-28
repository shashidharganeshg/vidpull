// src/shared/constants.js
var VIDEO_EXTENSIONS = [
  "mp4",
  "webm",
  "mov",
  "mkv",
  "avi",
  "flv",
  "ogv",
  "m4v",
  "3gp",
  "3g2",
  "wmv",
  "mpg",
  "mpeg",
  "f4v"
];
var AUDIO_EXTENSIONS = [
  "mp3",
  "m4a",
  "aac",
  "ogg",
  "oga",
  "opus",
  "wav",
  "flac",
  "weba",
  "wma"
];
var IGNORE_SEGMENT_EXTENSIONS = ["ts", "m4s", "cmfv", "cmfa", "cmft", "vtt", "webvtt", "srt"];
var VIDEO_MIME_PREFIXES = ["video/"];
var AUDIO_MIME_PREFIXES = ["audio/"];
var HLS_MIME_TYPES = [
  "application/vnd.apple.mpegurl",
  "application/x-mpegurl",
  "audio/mpegurl",
  "audio/x-mpegurl",
  "application/mpegurl"
];
var DASH_MIME_TYPES = ["application/dash+xml"];
var IGNORE_MIME_TYPES = [
  "video/mp2t",
  "video/iso.segment",
  "audio/iso.segment",
  "text/vtt",
  "image/"
];
var RESTRICTED_HOSTS = [
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "youtu.be",
  "music.youtube.com",
  "netflix.com",
  "www.netflix.com",
  "disneyplus.com",
  "www.disneyplus.com",
  "hulu.com",
  "www.hulu.com",
  "primevideo.com",
  "www.primevideo.com"
];
var DEFAULT_SETTINGS = {
  theme: "auto",
  // 'auto' | 'light' | 'dark'
  concurrency: 6,
  // parallel segments / range chunks
  hlsOutputFormat: "mp4",
  // 'mp4' (remuxed with mux.js) | 'ts'
  filenameTemplate: "{title}_{quality}",
  downloadSubfolder: "",
  // relative subfolder inside browser Downloads folder (e.g. 'VidPull/Movies')
  askSaveLocation: false,
  // if true, opens Save As dialog on every download
  minFileSizeBytes: 10 * 1024,
  // ignore tiny tracking clips < 10KB (if size known)
  autoDetect: true,
  useParallelForDirect: true,
  parallelMinSizeBytes: 5 * 1024 * 1024,
  // use parallel range downloader for >= 5MB direct files
  showNotifications: true,
  maxHistoryItems: 200
};
var STORAGE_KEYS = {
  SETTINGS: "vidpull_settings",
  HISTORY: "vidpull_history",
  TAB_MEDIA_PREFIX: "vidpull_tab_",
  ACTIVE_TASKS: "vidpull_active_tasks",
  RECORDINGS: "vidpull_recordings"
};
var MSG = {
  // Content -> Background
  DOM_MEDIA_FOUND: "DOM_MEDIA_FOUND",
  PAGE_RECORDING_STATE: "PAGE_RECORDING_STATE",
  PAGE_RECORDING_SAVE: "PAGE_RECORDING_SAVE",
  // Popup/Dashboard -> Background
  GET_TAB_MEDIA: "GET_TAB_MEDIA",
  CLEAR_TAB_MEDIA: "CLEAR_TAB_MEDIA",
  RESCAN_TAB: "RESCAN_TAB",
  INSPECT_MANIFEST: "INSPECT_MANIFEST",
  START_DOWNLOAD: "START_DOWNLOAD",
  START_BATCH_DOWNLOAD: "START_BATCH_DOWNLOAD",
  PAUSE_TASK: "PAUSE_TASK",
  RESUME_TASK: "RESUME_TASK",
  CANCEL_TASK: "CANCEL_TASK",
  RETRY_TASK: "RETRY_TASK",
  CLEAR_COMPLETED_TASKS: "CLEAR_COMPLETED_TASKS",
  GET_TASKS: "GET_TASKS",
  START_LIVE_RECORD: "START_LIVE_RECORD",
  STOP_LIVE_RECORD: "STOP_LIVE_RECORD",
  START_PAGE_RECORD: "START_PAGE_RECORD",
  STOP_PAGE_RECORD: "STOP_PAGE_RECORD",
  OPEN_DASHBOARD: "OPEN_DASHBOARD",
  GET_SETTINGS: "GET_SETTINGS",
  SAVE_SETTINGS: "SAVE_SETTINGS",
  GET_HISTORY: "GET_HISTORY",
  DELETE_HISTORY_ITEM: "DELETE_HISTORY_ITEM",
  CLEAR_HISTORY: "CLEAR_HISTORY",
  // Background -> Offscreen
  OFFSCREEN_START_DOWNLOAD: "OFFSCREEN_START_DOWNLOAD",
  OFFSCREEN_PAUSE_TASK: "OFFSCREEN_PAUSE_TASK",
  OFFSCREEN_RESUME_TASK: "OFFSCREEN_RESUME_TASK",
  OFFSCREEN_CANCEL_TASK: "OFFSCREEN_CANCEL_TASK",
  OFFSCREEN_START_LIVE_RECORD: "OFFSCREEN_START_LIVE_RECORD",
  OFFSCREEN_STOP_LIVE_RECORD: "OFFSCREEN_STOP_LIVE_RECORD",
  OFFSCREEN_INSPECT_URL: "OFFSCREEN_INSPECT_URL",
  // Offscreen -> Background
  OFFSCREEN_TASK_UPDATE: "OFFSCREEN_TASK_UPDATE",
  OFFSCREEN_TASK_COMPLETE: "OFFSCREEN_TASK_COMPLETE",
  OFFSCREEN_TASK_ERROR: "OFFSCREEN_TASK_ERROR",
  // Background -> Popup/Dashboard broadcasts
  TASKS_UPDATED: "TASKS_UPDATED",
  MEDIA_UPDATED: "MEDIA_UPDATED",
  HISTORY_UPDATED: "HISTORY_UPDATED",
  RECORDING_UPDATED: "RECORDING_UPDATED",
  // Background -> Content
  SCAN_DOM: "SCAN_DOM",
  START_MEDIA_RECORDER: "START_MEDIA_RECORDER",
  STOP_MEDIA_RECORDER: "STOP_MEDIA_RECORDER",
  CAST_VIDEO: "CAST_VIDEO"
};

// src/shared/storage.js
async function getSettings() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.SETTINGS);
  return { ...DEFAULT_SETTINGS, ...data[STORAGE_KEYS.SETTINGS] || {} };
}
async function saveSettings(partial) {
  const current = await getSettings();
  const next = { ...current, ...partial };
  await chrome.storage.local.set({ [STORAGE_KEYS.SETTINGS]: next });
  return next;
}
async function getHistory() {
  const data = await chrome.storage.local.get(STORAGE_KEYS.HISTORY);
  return Array.isArray(data[STORAGE_KEYS.HISTORY]) ? data[STORAGE_KEYS.HISTORY] : [];
}
var historyQueue = Promise.resolve();
function addHistoryItem(item) {
  historyQueue = historyQueue.then(async () => {
    const settings = await getSettings();
    const history = await getHistory();
    const filtered = history.filter((h) => h.id !== item.id);
    filtered.unshift({ ...item, savedAt: item.savedAt || Date.now() });
    const trimmed = filtered.slice(0, settings.maxHistoryItems || 200);
    await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: trimmed });
    return trimmed;
  }).catch(() => []);
  return historyQueue;
}
async function deleteHistoryItem(id) {
  const history = await getHistory();
  const next = history.filter((h) => h.id !== id);
  await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: next });
  return next;
}
async function clearHistory() {
  await chrome.storage.local.set({ [STORAGE_KEYS.HISTORY]: [] });
  return [];
}

// src/shared/utils.js
function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
function normalizeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    u.hash = "";
    return u.toString();
  } catch {
    return rawUrl;
  }
}
function getExtension(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const pathname = u.pathname;
    const dot = pathname.lastIndexOf(".");
    if (dot === -1) return "";
    return pathname.slice(dot + 1).toLowerCase().split(/[?#]/)[0];
  } catch {
    return "";
  }
}
function getFilenameFromUrl(rawUrl, fallback = "video") {
  try {
    const u = new URL(rawUrl);
    const parts = u.pathname.split("/").filter(Boolean);
    const last = parts[parts.length - 1] || "";
    if (last && last.length < 180) {
      return decodeURIComponent(last).replace(/\.[^.]+$/, "") || fallback;
    }
    return fallback;
  } catch {
    return fallback;
  }
}
function sanitizeFilename(name, maxLen = 110, fallback = "video") {
  const cleaned = String(name ?? "").replace(/[<>:"/\\|?*\x00-\x1f]/g, "_").replace(/\s+/g, " ").trim().replace(/\.+$/, "");
  return (cleaned || fallback).slice(0, maxLen);
}
function buildFilename(template, meta, ext) {
  const safeTitle = sanitizeFilename(meta.title || meta.pageTitle || "video", 80, "video");
  const quality = sanitizeFilename(meta.qualityLabel || meta.resolution || "", 24, "");
  const host = sanitizeFilename(getDomain(meta.pageUrl || meta.url || ""), 30, "");
  const date = (/* @__PURE__ */ new Date()).toISOString().slice(0, 10);
  let base = (template || "{title}_{quality}").replace(/\{title\}/g, safeTitle).replace(/\{quality\}/g, quality).replace(/\{host\}/g, host).replace(/\{date\}/g, date).replace(/_+/g, "_").replace(/^_|_$/g, "").trim();
  if (!base) base = safeTitle;
  const cleanExt = (ext || "mp4").replace(/^\./, "").toLowerCase();
  if (base.toLowerCase().endsWith("." + cleanExt)) return sanitizeFilename(base, 120, "video");
  return `${sanitizeFilename(base, 110, "video")}.${cleanExt}`;
}
function sanitizeSubfolder(raw) {
  const normalized = String(raw ?? "").trim().replace(/^[a-zA-Z]:[\\/]+/, "").replace(/\\+/g, "/");
  const parts = normalized.split("/").map((seg) => sanitizeFilename(seg, 50, "")).filter((seg) => seg && seg !== "." && seg !== "..");
  return parts.join("/");
}
function joinDownloadPath(subfolder, filename) {
  const safeFolder = sanitizeSubfolder(subfolder);
  const safeFile = sanitizeFilename(filename, 120, "video.mp4");
  return safeFolder ? `${safeFolder}/${safeFile}` : safeFile;
}
function getDomain(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
}
function isRestrictedPage(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return RESTRICTED_HOSTS.some((h) => host === h || host.endsWith("." + h));
  } catch {
    return false;
  }
}
function isInternalUrl(rawUrl) {
  if (!rawUrl) return true;
  return /^(chrome|edge|brave|chrome-extension|about|devtools|data|javascript):/i.test(rawUrl);
}
function formatBitrate(bps) {
  if (!Number.isFinite(bps) || bps <= 0) return "";
  if (bps >= 1e6) return `${(bps / 1e6).toFixed(1)} Mbps`;
  return `${Math.round(bps / 1e3)} kbps`;
}
function getQualityLabel(width, height, bandwidth) {
  if (height >= 4320) return "8K";
  if (height >= 2160) return "4K";
  if (height >= 1440) return "1440p";
  if (height >= 1080) return "1080p";
  if (height >= 720) return "720p";
  if (height >= 480) return "480p";
  if (height >= 360) return "360p";
  if (height >= 240) return "240p";
  if (height > 0) return `${height}p`;
  if (width >= 1920) return "1080p";
  if (width >= 1280) return "720p";
  if (bandwidth) return formatBitrate(bandwidth);
  return "";
}
function parseHeader(headers, name) {
  if (!headers) return "";
  const target = name.toLowerCase();
  const match = headers.find((h) => h.name && h.name.toLowerCase() === target);
  return match ? match.value || "" : "";
}
function cleanMimeType(mime) {
  return String(mime || "").split(";")[0].trim().toLowerCase();
}

// src/background/service-worker.js
var tabMediaMap = /* @__PURE__ */ new Map();
var tabReferers = /* @__PURE__ */ new Map();
var tasksMap = /* @__PURE__ */ new Map();
var nativeDownloadToTask = /* @__PURE__ */ new Map();
var pageRecordings = /* @__PURE__ */ new Map();
var activeDnrRuleIds = /* @__PURE__ */ new Set();
var nextDnrRuleId = 5e3;
var creatingOffscreen = null;
function broadcast(msg) {
  chrome.runtime.sendMessage(msg).catch(() => {
  });
}
function classifyMedia(url, mimeType) {
  if (!url || isInternalUrl(url)) return null;
  const ext = getExtension(url);
  const mime = cleanMimeType(mimeType);
  if (IGNORE_SEGMENT_EXTENSIONS.includes(ext)) return null;
  if (mime && IGNORE_MIME_TYPES.some((p) => mime.startsWith(p))) return null;
  if (/\.js(\?|$)|\.css(\?|$)|\.json(\?|$)|\.xml(\?|$)|\.png(\?|$)|\.jpg(\?|$)|\.webp(\?|$)|\.gif(\?|$)|\.svg(\?|$)/i.test(url)) {
    if (ext !== "mpd" && !mime.includes("dash") && !mime.includes("mpegurl")) {
      return null;
    }
  }
  if (ext === "m3u8" || HLS_MIME_TYPES.includes(mime)) {
    return { kind: "hls", format: "HLS" };
  }
  if (ext === "mpd" || DASH_MIME_TYPES.includes(mime)) {
    return { kind: "dash", format: "DASH" };
  }
  if (VIDEO_EXTENSIONS.includes(ext) || mime && VIDEO_MIME_PREFIXES.some((p) => mime.startsWith(p))) {
    const fmt = (ext || mime.split("/")[1] || "mp4").toUpperCase().replace("QUICKTIME", "MOV").replace("X-MATROSKA", "MKV");
    return { kind: "video", format: fmt };
  }
  if (AUDIO_EXTENSIONS.includes(ext) || mime && AUDIO_MIME_PREFIXES.some((p) => mime.startsWith(p))) {
    const fmt = (ext || mime.split("/")[1] || "mp3").toUpperCase().replace("MPEG", "MP3").replace("X-M4A", "M4A");
    return { kind: "audio", format: fmt };
  }
  return null;
}
async function persistTabMedia(tabId) {
  const map = tabMediaMap.get(tabId);
  const list = map ? Array.from(map.values()) : [];
  await chrome.storage.session.set({ [`${STORAGE_KEYS.TAB_MEDIA_PREFIX}${tabId}`]: list }).catch(() => {
  });
}
async function loadTabMedia(tabId) {
  if (tabMediaMap.has(tabId)) {
    return Array.from(tabMediaMap.get(tabId).values());
  }
  const key = `${STORAGE_KEYS.TAB_MEDIA_PREFIX}${tabId}`;
  const data = await chrome.storage.session.get(key).catch(() => ({}));
  const list = Array.isArray(data[key]) ? data[key] : [];
  const map = /* @__PURE__ */ new Map();
  list.forEach((item) => map.set(item.id, item));
  tabMediaMap.set(tabId, map);
  return list;
}
async function persistTasks() {
  const list = Array.from(tasksMap.values());
  await chrome.storage.session.set({ [STORAGE_KEYS.ACTIVE_TASKS]: list }).catch(() => {
  });
}
async function hydrateTasks() {
  if (tasksMap.size > 0) return;
  const data = await chrome.storage.session.get(STORAGE_KEYS.ACTIVE_TASKS).catch(() => ({}));
  const list = Array.isArray(data[STORAGE_KEYS.ACTIVE_TASKS]) ? data[STORAGE_KEYS.ACTIVE_TASKS] : [];
  list.forEach((t) => tasksMap.set(t.id, t));
}
async function updateBadge(tabId) {
  if (tabId < 0) return;
  const rec = pageRecordings.get(tabId);
  if (rec && rec.recording) {
    chrome.action.setBadgeText({ tabId, text: "REC" }).catch(() => {
    });
    chrome.action.setBadgeBackgroundColor({ tabId, color: "#EF4444" }).catch(() => {
    });
    return;
  }
  const map = tabMediaMap.get(tabId);
  const count = map ? map.size : 0;
  chrome.action.setBadgeText({ tabId, text: count > 0 ? String(count > 99 ? "99+" : count) : "" }).catch(() => {
  });
  chrome.action.setBadgeBackgroundColor({ tabId, color: "#6366F1" }).catch(() => {
  });
}
async function upsertMediaItem(tabId, incoming) {
  if (tabId < 0 || !incoming || !incoming.url) return null;
  const settings = await getSettings();
  if (!settings.autoDetect && incoming.source === "network") return null;
  const normUrl = normalizeUrl(incoming.url);
  const id = hashString(normUrl);
  if (!tabMediaMap.has(tabId)) {
    await loadTabMedia(tabId);
  }
  const map = tabMediaMap.get(tabId);
  const existing = map.get(id);
  const size = incoming.size || existing?.size || 0;
  if (size > 0 && incoming.kind !== "hls" && incoming.kind !== "dash" && size < settings.minFileSizeBytes) {
    return null;
  }
  let tabInfo = null;
  try {
    tabInfo = await chrome.tabs.get(tabId);
  } catch {
  }
  const pageUrl = incoming.pageUrl || existing?.pageUrl || tabInfo?.url || "";
  if (pageUrl && isRestrictedPage(pageUrl)) {
    return null;
  }
  const pageTitle = incoming.pageTitle || existing?.pageTitle || tabInfo?.title || "";
  const width = incoming.width || existing?.width || 0;
  const height = incoming.height || existing?.height || 0;
  const qualityLabel = incoming.qualityLabel || getQualityLabel(width, height, incoming.bandwidth) || existing?.qualityLabel || "";
  const merged = {
    id,
    tabId,
    url: normUrl,
    kind: incoming.kind || existing?.kind || "video",
    format: incoming.format || existing?.format || "VIDEO",
    mimeType: cleanMimeType(incoming.mimeType || existing?.mimeType || ""),
    size,
    supportsRanges: Boolean(incoming.supportsRanges ?? existing?.supportsRanges),
    width,
    height,
    resolution: width && height ? `${width}x${height}` : existing?.resolution || "",
    qualityLabel,
    duration: incoming.duration || existing?.duration || 0,
    title: incoming.title || existing?.title || pageTitle || getFilenameFromUrl(normUrl),
    thumbnail: incoming.thumbnail || existing?.thumbnail || "",
    pageUrl,
    pageTitle,
    referer: incoming.referer || existing?.referer || tabReferers.get(normUrl)?.referer || pageUrl,
    source: incoming.source || existing?.source || "network",
    detectedAt: existing?.detectedAt || Date.now(),
    isLive: Boolean(incoming.isLive ?? existing?.isLive),
    hasDrm: Boolean(incoming.hasDrm ?? existing?.hasDrm),
    variants: incoming.variants || existing?.variants || null,
    audioTracks: incoming.audioTracks || existing?.audioTracks || null
  };
  map.set(id, merged);
  await persistTabMedia(tabId);
  await updateBadge(tabId);
  broadcast({ type: MSG.MEDIA_UPDATED, tabId, item: merged });
  return merged;
}
chrome.webRequest.onBeforeSendHeaders.addListener(
  (details) => {
    if (details.tabId < 0) return;
    const referer = parseHeader(details.requestHeaders, "referer");
    const origin = parseHeader(details.requestHeaders, "origin");
    if (referer || origin) {
      tabReferers.set(normalizeUrl(details.url), { referer, origin });
      if (tabReferers.size > 500) {
        const firstKey = tabReferers.keys().next().value;
        tabReferers.delete(firstKey);
      }
    }
  },
  { urls: ["http://*/*", "https://*/*"], types: ["media", "xmlhttprequest", "other"] },
  ["requestHeaders", "extraHeaders"]
);
chrome.webRequest.onHeadersReceived.addListener(
  (details) => {
    if (details.tabId < 0) return;
    if (details.statusCode < 200 || details.statusCode >= 400) return;
    if (details.initiator && details.initiator.startsWith(`chrome-extension://${chrome.runtime.id}`)) {
      return;
    }
    const contentType = parseHeader(details.responseHeaders, "content-type");
    const classified = classifyMedia(details.url, contentType);
    if (!classified) return;
    const contentLength = parseInt(parseHeader(details.responseHeaders, "content-length") || "0", 10) || 0;
    const contentRange = parseHeader(details.responseHeaders, "content-range");
    let totalSize = contentLength;
    if (contentRange) {
      const m = /\/(\d+)$/.exec(contentRange);
      if (m) totalSize = parseInt(m[1], 10) || totalSize;
    }
    const acceptRanges = (parseHeader(details.responseHeaders, "accept-ranges") || "").toLowerCase();
    const supportsRanges = acceptRanges.includes("bytes") || Boolean(contentRange);
    upsertMediaItem(details.tabId, {
      url: details.url,
      kind: classified.kind,
      format: classified.format,
      mimeType: contentType,
      size: totalSize,
      supportsRanges,
      source: "network"
    }).catch(() => {
    });
  },
  { urls: ["http://*/*", "https://*/*"], types: ["media", "xmlhttprequest", "other"] },
  ["responseHeaders"]
);
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.tabId < 0) return;
    if (details.initiator && details.initiator.startsWith(`chrome-extension://${chrome.runtime.id}`)) {
      return;
    }
    const classified = classifyMedia(details.url, "");
    if (!classified) return;
    if (classified.kind === "hls" || classified.kind === "dash") {
      upsertMediaItem(details.tabId, {
        url: details.url,
        kind: classified.kind,
        format: classified.format,
        source: "network"
      }).catch(() => {
      });
    }
  },
  { urls: ["http://*/*", "https://*/*"], types: ["media", "xmlhttprequest", "other"] }
);
chrome.tabs.onUpdated.addListener(async (tabId, changeInfo) => {
  if (changeInfo.status === "loading" && changeInfo.url) {
    const oldMap = tabMediaMap.get(tabId);
    if (oldMap && oldMap.size > 0) {
      tabMediaMap.delete(tabId);
      await chrome.storage.session.remove(`${STORAGE_KEYS.TAB_MEDIA_PREFIX}${tabId}`).catch(() => {
      });
      await updateBadge(tabId);
    }
  }
});
chrome.tabs.onRemoved.addListener((tabId) => {
  tabMediaMap.delete(tabId);
  pageRecordings.delete(tabId);
  chrome.storage.session.remove(`${STORAGE_KEYS.TAB_MEDIA_PREFIX}${tabId}`).catch(() => {
  });
});
chrome.runtime.onInstalled.addListener(() => {
  chrome.contextMenus.removeAll(() => {
    chrome.contextMenus.create({
      id: "vidpull-download-media",
      title: "Download with VidPull",
      contexts: ["video", "audio", "link"]
    });
    chrome.contextMenus.create({
      id: "vidpull-open-dashboard",
      title: "Open VidPull Dashboard",
      contexts: ["action"]
    });
  });
});
chrome.contextMenus.onClicked.addListener((info, tab) => {
  if (info.menuItemId === "vidpull-open-dashboard") {
    openDashboard();
    return;
  }
  if (info.menuItemId === "vidpull-download-media") {
    const url = info.srcUrl || info.linkUrl;
    if (!url) return;
    const classified = classifyMedia(url, "") || { kind: "video", format: "MP4" };
    startDownload({
      url,
      kind: classified.kind,
      format: classified.format,
      title: tab?.title || getFilenameFromUrl(url),
      pageUrl: tab?.url || "",
      referer: tab?.url || ""
    }).catch(() => {
    });
  }
});
async function ensureOffscreenDocument() {
  const existing = await chrome.runtime.getContexts({
    contextTypes: ["OFFSCREEN_DOCUMENT"],
    documentUrls: [chrome.runtime.getURL("offscreen/offscreen.html")]
  });
  if (existing.length > 0) return;
  if (!creatingOffscreen) {
    creatingOffscreen = chrome.offscreen.createDocument({
      url: "offscreen/offscreen.html",
      reasons: ["BLOBS", "DOM_PARSER", "WORKERS"],
      justification: "Parse HLS/DASH manifests, download segments in parallel, decrypt AES-128, and transmux MPEG-TS to MP4 locally."
    }).finally(() => {
      creatingOffscreen = null;
    });
  }
  await creatingOffscreen;
}
async function registerRefererRule(targetUrl, referer) {
  if (!referer || isInternalUrl(referer)) return null;
  try {
    const target = new URL(targetUrl);
    const ref = new URL(referer);
    if (target.hostname === "localhost" || target.hostname === "127.0.0.1") return null;
    const ruleId = nextDnrRuleId++;
    activeDnrRuleIds.add(ruleId);
    await chrome.declarativeNetRequest.updateSessionRules({
      addRules: [
        {
          id: ruleId,
          priority: 1,
          action: {
            type: "modifyHeaders",
            requestHeaders: [
              { header: "Referer", operation: "set", value: referer },
              { header: "Origin", operation: "set", value: ref.origin }
            ]
          },
          condition: {
            requestDomains: [target.hostname],
            initiatorDomains: [chrome.runtime.id]
          }
        }
      ],
      removeRuleIds: [ruleId]
    });
    return ruleId;
  } catch {
    return null;
  }
}
async function removeRefererRule(ruleId) {
  if (!ruleId || !activeDnrRuleIds.has(ruleId)) return;
  activeDnrRuleIds.delete(ruleId);
  await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: [ruleId] }).catch(() => {
  });
}
async function openDashboard(hash = "") {
  const url = chrome.runtime.getURL(`dashboard/dashboard.html${hash}`);
  const tabs = await chrome.tabs.query({ url: chrome.runtime.getURL("dashboard/dashboard.html*") });
  if (tabs.length > 0) {
    await chrome.tabs.update(tabs[0].id, { active: true, url });
    if (tabs[0].windowId) await chrome.windows.update(tabs[0].windowId, { focused: true });
  } else {
    await chrome.tabs.create({ url });
  }
}
async function inspectManifest(url, tabId, itemId) {
  await ensureOffscreenDocument();
  const res = await chrome.runtime.sendMessage({
    type: MSG.OFFSCREEN_INSPECT_URL,
    url
  });
  if (res && res.ok && res.data && tabId >= 0 && itemId) {
    const map = tabMediaMap.get(tabId);
    const existing = map?.get(itemId);
    if (existing) {
      existing.variants = res.data.variants || [];
      existing.audioTracks = res.data.audioTracks || [];
      existing.isLive = Boolean(res.data.isLive);
      existing.hasDrm = Boolean(res.data.hasDrm);
      existing.drmSystem = res.data.drmSystem || existing.drmSystem || "";
      existing.inspected = true;
      existing.segmentCount = res.data.segments?.length || 0;
      if (res.data.totalDuration && !existing.duration) {
        existing.duration = res.data.totalDuration;
      }
      await persistTabMedia(tabId);
      broadcast({ type: MSG.MEDIA_UPDATED, tabId, item: existing });
    }
  }
  return res;
}
async function startDownload(options) {
  await hydrateTasks();
  const settings = await getSettings();
  const taskId = `task_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const ext = options.ext || getExtension(options.url) || (options.kind === "audio" ? "mp3" : "mp4");
  const outputFormat = options.outputFormat || settings.hlsOutputFormat || "mp4";
  const targetExt = options.kind === "hls" ? outputFormat : options.kind === "dash" ? options.isAudioOnly ? "m4a" : "mp4" : ext;
  const filename = buildFilename(
    settings.filenameTemplate,
    {
      title: options.title || getFilenameFromUrl(options.url),
      qualityLabel: options.qualityLabel || "",
      pageUrl: options.pageUrl || options.url
    },
    targetExt
  );
  const task = {
    id: taskId,
    url: options.url,
    kind: options.kind || "video",
    format: options.format || targetExt.toUpperCase(),
    title: options.title || getFilenameFromUrl(options.url),
    filename,
    filenameBase: filename.replace(/\.[^.]+$/, ""),
    ext: targetExt,
    outputFormat,
    qualityLabel: options.qualityLabel || "",
    representationId: options.representationId || "",
    pageUrl: options.pageUrl || "",
    referer: options.referer || options.pageUrl || "",
    thumbnail: options.thumbnail || "",
    totalBytes: options.size || 0,
    downloadedBytes: 0,
    progress: 0,
    speed: 0,
    eta: 0,
    status: "queued",
    phase: "Starting\u2026",
    error: "",
    createdAt: Date.now(),
    concurrency: settings.concurrency || 6,
    mode: "native",
    // 'native' | 'offscreen'
    dnrRuleId: null,
    chromeDownloadId: null
  };
  tasksMap.set(taskId, task);
  await persistTasks();
  broadcast({ type: MSG.TASKS_UPDATED, tasks: Array.from(tasksMap.values()) });
  const useOffscreen = task.kind === "hls" || task.kind === "dash" || settings.useParallelForDirect && task.supportsRanges !== false && task.totalBytes >= settings.parallelMinSizeBytes || Boolean(options.forceParallel);
  if (useOffscreen) {
    task.mode = "offscreen";
    task.dnrRuleId = await registerRefererRule(task.url, task.referer);
    await ensureOffscreenDocument();
    await chrome.runtime.sendMessage({
      type: MSG.OFFSCREEN_START_DOWNLOAD,
      task
    });
    return task;
  }
  try {
    const subfolder = sanitizeSubfolder(settings.downloadSubfolder);
    const saveAs = Boolean(settings.askSaveLocation);
    const downloadPath = joinDownloadPath(subfolder, task.filename);
    task.subfolder = subfolder;
    task.saveAs = saveAs;
    const dlId = await chrome.downloads.download({
      url: task.url,
      filename: downloadPath,
      saveAs,
      conflictAction: "uniquify"
    });
    task.chromeDownloadId = dlId;
    task.status = "downloading";
    task.phase = saveAs ? "Choosing save location\u2026" : "Downloading via browser\u2026";
    nativeDownloadToTask.set(dlId, taskId);
    await persistTasks();
    broadcast({ type: MSG.TASKS_UPDATED, tasks: Array.from(tasksMap.values()) });
  } catch (err) {
    task.mode = "offscreen";
    task.phase = "Retrying in local engine\u2026";
    await ensureOffscreenDocument();
    await chrome.runtime.sendMessage({ type: MSG.OFFSCREEN_START_DOWNLOAD, task });
  }
  return task;
}
async function startLiveRecord(options) {
  await hydrateTasks();
  const settings = await getSettings();
  const taskId = `rec_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
  const outputFormat = options.outputFormat || settings.hlsOutputFormat || "mp4";
  const filename = buildFilename(
    settings.filenameTemplate,
    { title: `${options.title || "live_stream"}_LIVE`, qualityLabel: options.qualityLabel || "", pageUrl: options.pageUrl || options.url },
    outputFormat
  );
  const task = {
    id: taskId,
    url: options.url,
    kind: "live-hls",
    format: "LIVE",
    title: options.title || "Live Stream",
    filename,
    filenameBase: filename.replace(/\.[^.]+$/, ""),
    ext: outputFormat,
    outputFormat,
    qualityLabel: options.qualityLabel || "LIVE",
    pageUrl: options.pageUrl || "",
    referer: options.referer || options.pageUrl || "",
    thumbnail: options.thumbnail || "",
    downloadedBytes: 0,
    completedSegments: 0,
    elapsed: 0,
    progress: 0,
    status: "recording",
    phase: "Starting live capture\u2026",
    createdAt: Date.now(),
    mode: "offscreen",
    dnrRuleId: null
  };
  task.dnrRuleId = await registerRefererRule(task.url, task.referer);
  tasksMap.set(taskId, task);
  await persistTasks();
  broadcast({ type: MSG.TASKS_UPDATED, tasks: Array.from(tasksMap.values()) });
  await ensureOffscreenDocument();
  await chrome.runtime.sendMessage({
    type: MSG.OFFSCREEN_START_LIVE_RECORD,
    task
  });
  return task;
}
chrome.downloads.onChanged.addListener(async (delta) => {
  const taskId = nativeDownloadToTask.get(delta.id);
  if (!taskId) return;
  const task = tasksMap.get(taskId);
  if (!task) return;
  if (delta.state?.current === "complete") {
    task.status = "completed";
    task.progress = 100;
    task.phase = task.saveAs ? "Saved to chosen location" : task.subfolder ? `Saved to Downloads/${task.subfolder}` : "Saved to Downloads";
    task.completedAt = Date.now();
    try {
      const [dlItem] = await chrome.downloads.search({ id: delta.id });
      const actualSize = dlItem?.fileSize > 0 ? dlItem.fileSize : dlItem?.totalBytes > 0 ? dlItem.totalBytes : 0;
      if (actualSize > 0) {
        task.totalBytes = actualSize;
        task.downloadedBytes = actualSize;
      }
    } catch {
    }
    nativeDownloadToTask.delete(delta.id);
    await addHistoryItem({
      id: task.id,
      title: task.title,
      filename: task.filename,
      url: task.url,
      pageUrl: task.pageUrl,
      format: task.format,
      qualityLabel: task.qualityLabel,
      size: task.totalBytes,
      thumbnail: task.thumbnail,
      status: "completed"
    });
    const history = await getHistory();
    broadcast({ type: MSG.HISTORY_UPDATED, history });
    maybeNotify("Download Complete", task.filename);
  } else if (delta.state?.current === "interrupted") {
    task.status = "error";
    task.error = delta.error?.current || "Download interrupted";
    task.phase = "Failed";
    nativeDownloadToTask.delete(delta.id);
  }
  await persistTasks();
  broadcast({ type: MSG.TASKS_UPDATED, tasks: Array.from(tasksMap.values()) });
});
function maybeNotify(title, message) {
  getSettings().then((s) => {
    if (!s.showNotifications) return;
    chrome.notifications.create({
      type: "basic",
      iconUrl: chrome.runtime.getURL("icons/icon-128.png"),
      title,
      message: String(message || "").slice(0, 120)
    }).catch(() => {
    });
  });
}
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || !msg.type) return;
  if (msg.type.startsWith("OFFSCREEN_") && msg.type !== MSG.OFFSCREEN_TASK_UPDATE && msg.type !== MSG.OFFSCREEN_TASK_COMPLETE && msg.type !== MSG.OFFSCREEN_TASK_ERROR) {
    return;
  }
  (async () => {
    switch (msg.type) {
      case MSG.DOM_MEDIA_FOUND: {
        const tabId = sender.tab?.id;
        if (tabId >= 0 && Array.isArray(msg.items)) {
          for (const item of msg.items) {
            const classified = classifyMedia(item.url, item.mimeType || "") || {
              kind: item.kind || "video",
              format: (item.kind || "video").toUpperCase()
            };
            await upsertMediaItem(tabId, { ...item, kind: classified.kind, format: classified.format });
          }
        }
        return { ok: true };
      }
      case MSG.PAGE_RECORDING_STATE: {
        const tabId = sender.tab?.id;
        if (tabId >= 0) {
          pageRecordings.set(tabId, {
            recording: msg.recording,
            bytes: msg.bytes || 0,
            duration: msg.duration || 0,
            title: msg.title || "",
            filename: msg.filename || "",
            saved: Boolean(msg.saved)
          });
          await updateBadge(tabId);
          broadcast({ type: MSG.RECORDING_UPDATED, tabId, state: pageRecordings.get(tabId) });
          if (msg.saved && msg.filename) {
            await addHistoryItem({
              id: `pagerec_${Date.now()}`,
              title: msg.title || "Page Recording",
              filename: msg.filename,
              url: sender.tab?.url || "",
              pageUrl: sender.tab?.url || "",
              format: "WEBM",
              qualityLabel: "REC",
              size: msg.bytes || 0,
              status: "completed"
            });
            maybeNotify("Recording Saved", msg.filename);
          }
        }
        return { ok: true };
      }
      case MSG.GET_TAB_MEDIA: {
        const tabId = msg.tabId;
        const items = await loadTabMedia(tabId);
        let tab = null;
        try {
          tab = await chrome.tabs.get(tabId);
        } catch {
        }
        return {
          ok: true,
          items,
          restricted: tab?.url ? isRestrictedPage(tab.url) : false,
          pageUrl: tab?.url || "",
          pageTitle: tab?.title || "",
          recording: pageRecordings.get(tabId) || { recording: false }
        };
      }
      case MSG.CLEAR_TAB_MEDIA: {
        const tabId = msg.tabId;
        tabMediaMap.delete(tabId);
        await chrome.storage.session.remove(`${STORAGE_KEYS.TAB_MEDIA_PREFIX}${tabId}`).catch(() => {
        });
        await updateBadge(tabId);
        return { ok: true };
      }
      case MSG.RESCAN_TAB: {
        const tabId = msg.tabId;
        try {
          const res = await chrome.tabs.sendMessage(tabId, { type: MSG.SCAN_DOM });
          const items = await loadTabMedia(tabId);
          return { ok: true, items, hasPlayableVideo: Boolean(res?.hasPlayableVideo) };
        } catch {
          return { ok: false, items: await loadTabMedia(tabId) };
        }
      }
      case MSG.INSPECT_MANIFEST: {
        return await inspectManifest(msg.url, msg.tabId, msg.itemId);
      }
      case MSG.START_DOWNLOAD: {
        const task = await startDownload(msg.options);
        return { ok: true, task };
      }
      case MSG.START_BATCH_DOWNLOAD: {
        const created = [];
        for (const opt of msg.items || []) {
          created.push(await startDownload(opt));
        }
        return { ok: true, tasks: created };
      }
      case MSG.START_LIVE_RECORD: {
        const task = await startLiveRecord(msg.options);
        return { ok: true, task };
      }
      case MSG.STOP_LIVE_RECORD: {
        await ensureOffscreenDocument();
        return await chrome.runtime.sendMessage({
          type: MSG.OFFSCREEN_STOP_LIVE_RECORD,
          taskId: msg.taskId
        });
      }
      case MSG.START_PAGE_RECORD: {
        return await chrome.tabs.sendMessage(msg.tabId, { type: MSG.START_MEDIA_RECORDER });
      }
      case MSG.STOP_PAGE_RECORD: {
        return await chrome.tabs.sendMessage(msg.tabId, { type: MSG.STOP_MEDIA_RECORDER });
      }
      case MSG.GET_TASKS: {
        await hydrateTasks();
        return { ok: true, tasks: Array.from(tasksMap.values()).sort((a, b) => b.createdAt - a.createdAt) };
      }
      case MSG.PAUSE_TASK: {
        await hydrateTasks();
        const task = tasksMap.get(msg.taskId);
        if (!task) return { ok: false };
        if (task.mode === "native" && task.chromeDownloadId) {
          await chrome.downloads.pause(task.chromeDownloadId);
          task.status = "paused";
          task.phase = "Paused";
          await persistTasks();
          broadcast({ type: MSG.TASKS_UPDATED, tasks: Array.from(tasksMap.values()) });
          return { ok: true };
        }
        await ensureOffscreenDocument();
        return await chrome.runtime.sendMessage({ type: MSG.OFFSCREEN_PAUSE_TASK, taskId: msg.taskId });
      }
      case MSG.RESUME_TASK: {
        await hydrateTasks();
        const task = tasksMap.get(msg.taskId);
        if (!task) return { ok: false };
        if (task.mode === "native" && task.chromeDownloadId) {
          await chrome.downloads.resume(task.chromeDownloadId);
          task.status = "downloading";
          task.phase = "Downloading\u2026";
          await persistTasks();
          broadcast({ type: MSG.TASKS_UPDATED, tasks: Array.from(tasksMap.values()) });
          return { ok: true };
        }
        await ensureOffscreenDocument();
        return await chrome.runtime.sendMessage({ type: MSG.OFFSCREEN_RESUME_TASK, taskId: msg.taskId });
      }
      case MSG.CANCEL_TASK: {
        await hydrateTasks();
        const task = tasksMap.get(msg.taskId);
        if (!task) return { ok: false };
        if (task.mode === "native" && task.chromeDownloadId) {
          await chrome.downloads.cancel(task.chromeDownloadId).catch(() => {
          });
          nativeDownloadToTask.delete(task.chromeDownloadId);
        } else {
          await ensureOffscreenDocument();
          await chrome.runtime.sendMessage({ type: MSG.OFFSCREEN_CANCEL_TASK, taskId: msg.taskId }).catch(() => {
          });
        }
        if (task.dnrRuleId) await removeRefererRule(task.dnrRuleId);
        task.status = "cancelled";
        task.phase = "Cancelled";
        await persistTasks();
        broadcast({ type: MSG.TASKS_UPDATED, tasks: Array.from(tasksMap.values()) });
        return { ok: true };
      }
      case MSG.RETRY_TASK: {
        await hydrateTasks();
        const old = tasksMap.get(msg.taskId);
        if (!old) return { ok: false };
        tasksMap.delete(msg.taskId);
        const task = await startDownload({
          url: old.url,
          kind: old.kind === "live-hls" ? "hls" : old.kind,
          format: old.format,
          title: old.title,
          qualityLabel: old.qualityLabel,
          representationId: old.representationId,
          pageUrl: old.pageUrl,
          referer: old.referer,
          thumbnail: old.thumbnail,
          outputFormat: old.outputFormat
        });
        return { ok: true, task };
      }
      case MSG.CLEAR_COMPLETED_TASKS: {
        await hydrateTasks();
        for (const [id, t] of tasksMap.entries()) {
          if (t.status === "completed" || t.status === "cancelled" || t.status === "error") {
            tasksMap.delete(id);
          }
        }
        await persistTasks();
        broadcast({ type: MSG.TASKS_UPDATED, tasks: Array.from(tasksMap.values()) });
        return { ok: true };
      }
      case MSG.OFFSCREEN_TASK_UPDATE: {
        await hydrateTasks();
        const task = tasksMap.get(msg.taskId);
        if (task) {
          Object.assign(task, msg.patch);
          await persistTasks();
          broadcast({ type: MSG.TASKS_UPDATED, tasks: Array.from(tasksMap.values()) });
        }
        return { ok: true };
      }
      case MSG.OFFSCREEN_TASK_COMPLETE: {
        await hydrateTasks();
        const task = tasksMap.get(msg.taskId);
        if (task) {
          const { blobUrl, size, ext, filenameBase } = msg.payload;
          const finalFilename = `${filenameBase || task.filenameBase}.${ext || task.ext}`;
          task.filename = finalFilename;
          task.totalBytes = size || task.totalBytes;
          task.downloadedBytes = size || task.downloadedBytes;
          task.progress = 100;
          task.phase = "Saving file\u2026";
          try {
            const settings = await getSettings();
            const subfolder = sanitizeSubfolder(settings.downloadSubfolder);
            const saveAs = Boolean(settings.askSaveLocation);
            const downloadPath = joinDownloadPath(subfolder, finalFilename);
            task.subfolder = subfolder;
            task.saveAs = saveAs;
            await chrome.downloads.download({
              url: blobUrl,
              filename: downloadPath,
              saveAs,
              conflictAction: "uniquify"
            });
            task.status = "completed";
            task.phase = saveAs ? "Saved to chosen location" : subfolder ? `Saved to Downloads/${subfolder}` : "Saved to Downloads";
            task.completedAt = Date.now();
            await addHistoryItem({
              id: task.id,
              title: task.title,
              filename: finalFilename,
              url: task.url,
              pageUrl: task.pageUrl,
              format: (ext || task.format).toUpperCase(),
              qualityLabel: task.qualityLabel,
              size: size || 0,
              thumbnail: task.thumbnail,
              status: "completed"
            });
            const history = await getHistory();
            broadcast({ type: MSG.HISTORY_UPDATED, history });
            maybeNotify("Download Complete", finalFilename);
          } catch (err) {
            task.status = "error";
            task.error = err?.message || "Failed to save file";
            task.phase = "Save failed";
          }
          if (task.dnrRuleId) await removeRefererRule(task.dnrRuleId);
          await persistTasks();
          broadcast({ type: MSG.TASKS_UPDATED, tasks: Array.from(tasksMap.values()) });
        }
        return { ok: true };
      }
      case MSG.OFFSCREEN_TASK_ERROR: {
        await hydrateTasks();
        const task = tasksMap.get(msg.taskId);
        if (task) {
          task.status = "error";
          task.error = msg.error;
          task.phase = "Error";
          if (task.dnrRuleId) await removeRefererRule(task.dnrRuleId);
          await persistTasks();
          broadcast({ type: MSG.TASKS_UPDATED, tasks: Array.from(tasksMap.values()) });
        }
        return { ok: true };
      }
      case MSG.OPEN_DASHBOARD: {
        await openDashboard(msg.hash || "");
        return { ok: true };
      }
      case MSG.GET_SETTINGS:
        return { ok: true, settings: await getSettings() };
      case MSG.SAVE_SETTINGS:
        return { ok: true, settings: await saveSettings(msg.partial || {}) };
      case MSG.GET_HISTORY:
        return { ok: true, history: await getHistory() };
      case MSG.DELETE_HISTORY_ITEM: {
        const history = await deleteHistoryItem(msg.id);
        broadcast({ type: MSG.HISTORY_UPDATED, history });
        return { ok: true, history };
      }
      case MSG.CLEAR_HISTORY: {
        const history = await clearHistory();
        broadcast({ type: MSG.HISTORY_UPDATED, history });
        return { ok: true, history };
      }
      default:
        return { ok: false, error: `Unknown message: ${msg.type}` };
    }
  })().then((res) => sendResponse(res)).catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
  return true;
});
