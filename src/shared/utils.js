import { RESTRICTED_HOSTS } from './constants.js';

export function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

export function normalizeUrl(rawUrl) {
  try {
    const u = new URL(rawUrl);
    u.hash = '';
    return u.toString();
  } catch {
    return rawUrl;
  }
}

export function resolveUrl(baseUrl, relativeUrl) {
  try {
    return new URL(relativeUrl, baseUrl).toString();
  } catch {
    return relativeUrl;
  }
}

export function getExtension(rawUrl) {
  try {
    const u = new URL(rawUrl);
    const pathname = u.pathname;
    const dot = pathname.lastIndexOf('.');
    if (dot === -1) return '';
    return pathname.slice(dot + 1).toLowerCase().split(/[?#]/)[0];
  } catch {
    return '';
  }
}

export function getFilenameFromUrl(rawUrl, fallback = 'video') {
  try {
    const u = new URL(rawUrl);
    const parts = u.pathname.split('/').filter(Boolean);
    const last = parts[parts.length - 1] || '';
    if (last && last.length < 180) {
      return decodeURIComponent(last).replace(/\.[^.]+$/, '') || fallback;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export function sanitizeFilename(name, maxLen = 110, fallback = 'video') {
  const cleaned = String(name ?? '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\.+$/, '');
  return (cleaned || fallback).slice(0, maxLen);
}

export function buildFilename(template, meta, ext) {
  const safeTitle = sanitizeFilename(meta.title || meta.pageTitle || 'video', 80, 'video');
  const quality = sanitizeFilename(meta.qualityLabel || meta.resolution || '', 24, '');
  const host = sanitizeFilename(getDomain(meta.pageUrl || meta.url || ''), 30, '');
  const date = new Date().toISOString().slice(0, 10);

  let base = (template || '{title}_{quality}')
    .replace(/\{title\}/g, safeTitle)
    .replace(/\{quality\}/g, quality)
    .replace(/\{host\}/g, host)
    .replace(/\{date\}/g, date)
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '')
    .trim();

  if (!base) base = safeTitle;
  const cleanExt = (ext || 'mp4').replace(/^\./, '').toLowerCase();
  if (base.toLowerCase().endsWith('.' + cleanExt)) return sanitizeFilename(base, 120, 'video');
  return `${sanitizeFilename(base, 110, 'video')}.${cleanExt}`;
}

export function sanitizeSubfolder(raw) {
  // Chrome's downloads API only allows relative paths using forward slashes inside Downloads/.
  const normalized = String(raw ?? '')
    .trim()
    .replace(/^[a-zA-Z]:[\\/]+/, '') // strip Windows drive letter if pasted
    .replace(/\\+/g, '/');

  const parts = normalized
    .split('/')
    .map((seg) => sanitizeFilename(seg, 50, ''))
    .filter((seg) => seg && seg !== '.' && seg !== '..');

  return parts.join('/');
}

export function joinDownloadPath(subfolder, filename) {
  const safeFolder = sanitizeSubfolder(subfolder);
  const safeFile = sanitizeFilename(filename, 120, 'video.mp4');
  return safeFolder ? `${safeFolder}/${safeFile}` : safeFile;
}

export function getDomain(rawUrl) {
  try {
    return new URL(rawUrl).hostname.replace(/^www\./, '');
  } catch {
    return '';
  }
}

export function isRestrictedPage(rawUrl) {
  try {
    const host = new URL(rawUrl).hostname.toLowerCase();
    return RESTRICTED_HOSTS.some((h) => host === h || host.endsWith('.' + h));
  } catch {
    return false;
  }
}

export function isInternalUrl(rawUrl) {
  if (!rawUrl) return true;
  return /^(chrome|edge|brave|chrome-extension|about|devtools|data|javascript):/i.test(rawUrl);
}

export function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let i = 0;
  let val = bytes;
  while (val >= 1024 && i < units.length - 1) {
    val /= 1024;
    i++;
  }
  return `${val >= 100 || i === 0 ? val.toFixed(0) : val.toFixed(1)} ${units[i]}`;
}

export function formatDuration(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0) return '';
  const total = Math.floor(seconds);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}:${String(s).padStart(2, '0')}`;
}

export function formatBitrate(bps) {
  if (!Number.isFinite(bps) || bps <= 0) return '';
  if (bps >= 1_000_000) return `${(bps / 1_000_000).toFixed(1)} Mbps`;
  return `${Math.round(bps / 1000)} kbps`;
}

export function formatSpeed(bytesPerSec) {
  if (!Number.isFinite(bytesPerSec) || bytesPerSec <= 0) return '';
  return `${formatBytes(bytesPerSec)}/s`;
}

export function formatEta(seconds) {
  if (!Number.isFinite(seconds) || seconds <= 0 || seconds > 86400 * 7) return '';
  if (seconds < 60) return `${Math.ceil(seconds)}s left`;
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}m ${s}s left`;
}

export function getQualityLabel(width, height, bandwidth) {
  if (height >= 4320) return '8K';
  if (height >= 2160) return '4K';
  if (height >= 1440) return '1440p';
  if (height >= 1080) return '1080p';
  if (height >= 720) return '720p';
  if (height >= 480) return '480p';
  if (height >= 360) return '360p';
  if (height >= 240) return '240p';
  if (height > 0) return `${height}p`;
  if (width >= 1920) return '1080p';
  if (width >= 1280) return '720p';
  if (bandwidth) return formatBitrate(bandwidth);
  return '';
}

export function relativeTime(ts) {
  const diff = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diff < 60) return 'just now';
  if (diff < 3600) return `${Math.floor(diff / 60)}m ago`;
  if (diff < 86400) return `${Math.floor(diff / 3600)}h ago`;
  return new Date(ts).toLocaleDateString();
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function parseHeader(headers, name) {
  if (!headers) return '';
  const target = name.toLowerCase();
  const match = headers.find((h) => h.name && h.name.toLowerCase() === target);
  return match ? match.value || '' : '';
}

export function cleanMimeType(mime) {
  return String(mime || '').split(';')[0].trim().toLowerCase();
}
