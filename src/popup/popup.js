import Hls from 'hls.js';
import { MSG } from '../shared/constants.js';
import {
  escapeHtml,
  formatBitrate,
  formatBytes,
  formatDuration,
  formatSpeed,
  getDomain
} from '../shared/utils.js';

let currentTabId = -1;
let allItems = [];
let selectedIds = new Set();
let currentFilter = 'all';
let currentSort = 'newest';
let searchQuery = '';
let settings = { theme: 'auto', hlsOutputFormat: 'mp4' };
let previewHls = null;
let previewItem = null;
let isPageRecording = false;
let restrictedPage = false;

const $ = (id) => document.getElementById(id);

function showToast(msg, ms = 2200) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), ms);
}

function applyTheme(theme) {
  if (theme === 'dark' || theme === 'light') {
    document.documentElement.setAttribute('data-theme', theme);
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
}

function getFilteredItems() {
  let list = allItems.slice();

  if (currentFilter === 'video') {
    list = list.filter((i) => i.kind === 'video');
  } else if (currentFilter === 'stream') {
    list = list.filter((i) => i.kind === 'hls' || i.kind === 'dash');
  } else if (currentFilter === 'audio') {
    list = list.filter((i) => i.kind === 'audio');
  }

  if (searchQuery) {
    const q = searchQuery.toLowerCase();
    list = list.filter(
      (i) =>
        (i.title || '').toLowerCase().includes(q) ||
        (i.format || '').toLowerCase().includes(q) ||
        (i.qualityLabel || '').toLowerCase().includes(q) ||
        (i.url || '').toLowerCase().includes(q)
    );
  }

  if (currentSort === 'quality') {
    list.sort((a, b) => (b.height || 0) - (a.height || 0) || (b.size || 0) - (a.size || 0));
  } else if (currentSort === 'size') {
    list.sort((a, b) => (b.size || 0) - (a.size || 0));
  } else {
    list.sort((a, b) => (b.detectedAt || 0) - (a.detectedAt || 0));
  }

  return list;
}

function updateCounts() {
  $('countAll').textContent = allItems.length;
  $('countVideo').textContent = allItems.filter((i) => i.kind === 'video').length;
  $('countStream').textContent = allItems.filter((i) => i.kind === 'hls' || i.kind === 'dash').length;
  $('countAudio').textContent = allItems.filter((i) => i.kind === 'audio').length;
  $('searchRow').classList.toggle('hidden', allItems.length < 4);
}

function updateBatchButton() {
  const validSelected = Array.from(selectedIds).filter((id) => allItems.some((i) => i.id === id));
  selectedIds = new Set(validSelected);
  $('selectedCount').textContent = validSelected.length;
  $('btnBatchDownload').disabled = validSelected.length === 0;
}

function renderMediaList() {
  updateCounts();
  updateBatchButton();

  const listEl = $('mediaList');
  const emptyEl = $('emptyState');
  const filtered = getFilteredItems();

  if (restrictedPage && allItems.length === 0) {
    listEl.classList.add('hidden');
    emptyEl.classList.remove('hidden');
    $('emptyTitle').textContent = 'Protected platform detected';
    $('emptySub').textContent =
      'Downloading from this site is restricted due to DRM/platform policies. VidPull works on standard HTML5, MP4, WebM, HLS (.m3u8) and DASH (.mpd) sites.';
    $('emptyActions').classList.add('hidden');
    return;
  }

  if (filtered.length === 0) {
    listEl.classList.add('hidden');
    emptyEl.classList.remove('hidden');
    $('emptyActions').classList.remove('hidden');
    $('emptyTitle').textContent = allItems.length ? 'No matching media' : 'No media detected yet';
    $('emptySub').textContent = allItems.length
      ? 'Try switching filters or clearing your search.'
      : 'Play a video or audio stream on this page, then click Rescan if needed.';
    return;
  }

  emptyEl.classList.add('hidden');
  listEl.classList.remove('hidden');

  listEl.innerHTML = filtered
    .map((item) => {
      const checked = selectedIds.has(item.id) ? 'checked' : '';
      const isStream = item.kind === 'hls' || item.kind === 'dash';
      const isAudio = item.kind === 'audio';
      const badges = [];

      badges.push(`<span class="badge badge-format">${escapeHtml(item.format || item.kind.toUpperCase())}</span>`);
      if (item.qualityLabel) {
        badges.push(`<span class="badge badge-quality">${escapeHtml(item.qualityLabel)}</span>`);
      }
      if (item.isLive) {
        badges.push(`<span class="badge badge-live">LIVE</span>`);
      }
      if (item.hasDrm) {
        const drmLabel = item.drmSystem ? `DRM (${item.drmSystem})` : 'DRM';
        badges.push(`<span class="badge badge-drm" title="Encrypted with DRM — cannot be downloaded">${escapeHtml(drmLabel)}</span>`);
      }
      if (item.size > 0) {
        badges.push(`<span class="badge">${escapeHtml(formatBytes(item.size))}</span>`);
      }
      if (item.duration > 0 && !item.isLive) {
        badges.push(`<span class="badge">${escapeHtml(formatDuration(item.duration))}</span>`);
      }
      if (item.variants && item.variants.length > 0) {
        badges.push(`<span class="badge">${item.variants.length} qualities</span>`);
      }

      const thumbContent = item.thumbnail
        ? `<img src="${escapeHtml(item.thumbnail)}" alt="">`
        : `<span>${escapeHtml(item.format || (isAudio ? 'AUDIO' : 'VIDEO'))}</span>`;

      let variantSelectHtml = '';
      if (isStream && item.variants && item.variants.length > 0) {
        const opts = item.variants.map((v, idx) => {
          const label = [v.qualityLabel, v.resolution, v.bandwidth ? formatBitrate(v.bandwidth) : '']
            .filter(Boolean)
            .join(' • ');
          return `<option value="${idx}">${escapeHtml(label || `Variant ${idx + 1}`)}</option>`;
        });
        if (item.audioTracks && item.audioTracks.length > 0) {
          item.audioTracks.forEach((a, idx) => {
            opts.push(
              `<option value="audio:${idx}">🎵 ${escapeHtml(a.name || a.lang || 'Audio Only')}</option>`
            );
          });
        }
        variantSelectHtml = `<select class="variant-select" data-id="${item.id}">${opts.join('')}</select>`;
      } else if (isStream && !item.hasDrm && !item.inspected) {
        variantSelectHtml = `<button class="btn btn-sm btn-ghost btn-inspect" data-id="${item.id}">Load Qualities</button>`;
      } else if (isStream && item.inspected && item.segmentCount > 0) {
        variantSelectHtml = `<span class="badge">${item.segmentCount} segs${item.isLive ? ' • live' : ''}</span>`;
      }

      return `
        <div class="media-card" data-id="${item.id}">
          <div class="card-top">
            <input type="checkbox" class="card-check" data-id="${item.id}" ${checked} ${item.hasDrm ? 'disabled' : ''}>
            <div class="thumb-wrap ${isAudio ? 'audio' : ''}" data-action="preview" data-id="${item.id}" title="Preview in player">
              ${thumbContent}
              <div class="thumb-play">
                <svg viewBox="0 0 24 24" fill="#fff" width="18" height="18"><path d="M8 5v14l11-7z"/></svg>
              </div>
            </div>
            <div class="card-info">
              <div class="card-title" title="${escapeHtml(item.title)}">${escapeHtml(item.title)}</div>
              <div class="card-badges">${badges.join('')}</div>
            </div>
          </div>
          <div class="card-actions">
            ${variantSelectHtml}
            <div class="action-group">
              <button class="btn btn-sm btn-ghost" data-action="copy" data-id="${item.id}" title="Copy stream URL">Copy</button>
              <button class="btn btn-sm btn-secondary" data-action="preview" data-id="${item.id}" title="Preview & Cast">Preview</button>
              ${
                item.isLive && !item.hasDrm
                  ? `<button class="btn btn-sm btn-danger" data-action="live-rec" data-id="${item.id}">Record</button>`
                  : `<button class="btn btn-sm btn-primary" data-action="download" data-id="${item.id}" ${item.hasDrm ? 'disabled title="DRM protected — cannot download"' : ''}>Download</button>`
              }
            </div>
          </div>
          ${item.hasDrm ? `<div class="drm-note">DRM-encrypted${item.drmSystem ? ` (${escapeHtml(item.drmSystem)})` : ''} — protected streams cannot be downloaded.</div>` : ''}
        </div>
      `;
    })
    .join('');

  bindCardEvents();
}

function getSelectedOptionForItem(item) {
  const sel = document.querySelector(`.variant-select[data-id="${item.id}"]`);
  if (!sel || !item.variants) {
    return {
      url: item.url,
      kind: item.kind,
      format: item.format,
      title: item.title,
      qualityLabel: item.qualityLabel,
      pageUrl: item.pageUrl,
      referer: item.referer,
      thumbnail: item.thumbnail,
      size: item.size
    };
  }
  const val = sel.value;
  if (val.startsWith('audio:')) {
    const aIdx = parseInt(val.split(':')[1], 10);
    const track = item.audioTracks?.[aIdx];
    if (track) {
      return {
        url: item.kind === 'dash' ? item.url : track.url,
        kind: item.kind,
        format: item.kind === 'dash' ? 'M4A' : 'AAC',
        title: item.title,
        qualityLabel: track.name || 'Audio',
        representationId: track.representationId || track.id || '',
        isAudioOnly: true,
        pageUrl: item.pageUrl,
        referer: item.referer,
        thumbnail: item.thumbnail
      };
    }
  }
  const vIdx = parseInt(val, 10);
  const variant = item.variants[vIdx];
  if (!variant) return { url: item.url, kind: item.kind, title: item.title };
  return {
    url: item.kind === 'dash' ? item.url : variant.url,
    kind: item.kind,
    format: item.format,
    title: item.title,
    qualityLabel: variant.qualityLabel,
    representationId: variant.representationId || variant.id || '',
    isAudioOnly: Boolean(variant.isAudioOnly),
    pageUrl: item.pageUrl,
    referer: item.referer,
    thumbnail: item.thumbnail
  };
}

function bindCardEvents() {
  document.querySelectorAll('.card-check').forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = cb.dataset.id;
      if (cb.checked) selectedIds.add(id);
      else selectedIds.delete(id);
      updateBatchButton();
    });
  });

  document.querySelectorAll('.btn-inspect').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = allItems.find((i) => i.id === btn.dataset.id);
      if (!item) return;
      btn.disabled = true;
      btn.textContent = 'Loading…';
      const res = await chrome.runtime.sendMessage({
        type: MSG.INSPECT_MANIFEST,
        url: item.url,
        tabId: currentTabId,
        itemId: item.id
      });
      if (res && res.ok && res.data) {
        item.variants = res.data.variants || [];
        item.audioTracks = res.data.audioTracks || [];
        item.isLive = Boolean(res.data.isLive);
        item.hasDrm = Boolean(res.data.hasDrm);
        item.drmSystem = res.data.drmSystem || '';
        item.inspected = true;
        item.segmentCount = res.data.segments?.length || 0;
        if (res.data.totalDuration && !item.duration) item.duration = res.data.totalDuration;
        renderMediaList();
        const msg = item.hasDrm
          ? 'Stream uses DRM encryption'
          : item.variants.length > 0
            ? `Found ${item.variants.length} quality variant(s)${item.isLive ? ' (LIVE)' : ''}`
            : item.isLive
              ? 'Live stream ready to record'
              : `Single stream ready (${item.segmentCount} segments)`;
        showToast(msg);
      } else {
        btn.disabled = false;
        btn.textContent = 'Load Qualities';
        showToast(res?.error || 'Could not inspect manifest');
      }
    });
  });

  document.querySelectorAll('[data-action="copy"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = allItems.find((i) => i.id === btn.dataset.id);
      if (!item) return;
      await navigator.clipboard.writeText(item.url);
      showToast('Stream URL copied');
    });
  });

  document.querySelectorAll('[data-action="preview"]').forEach((el) => {
    el.addEventListener('click', () => {
      const item = allItems.find((i) => i.id === el.dataset.id);
      if (item) openPreview(item);
    });
  });

  document.querySelectorAll('[data-action="download"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = allItems.find((i) => i.id === btn.dataset.id);
      if (!item) return;
      const options = getSelectedOptionForItem(item);
      btn.disabled = true;
      btn.textContent = 'Starting…';
      const res = await chrome.runtime.sendMessage({ type: MSG.START_DOWNLOAD, options });
      if (res?.ok) {
        showToast(`Queued: ${options.title.slice(0, 26)}`);
      } else {
        showToast(res?.error || 'Download failed');
      }
      setTimeout(() => {
        btn.disabled = false;
        btn.textContent = 'Download';
      }, 900);
    });
  });

  document.querySelectorAll('[data-action="live-rec"]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const item = allItems.find((i) => i.id === btn.dataset.id);
      if (!item) return;
      const options = getSelectedOptionForItem(item);
      const res = await chrome.runtime.sendMessage({ type: MSG.START_LIVE_RECORD, options });
      if (res?.ok) {
        showToast('Live recording started — manage in Dashboard');
      } else {
        showToast(res?.error || 'Failed to start live recording');
      }
    });
  });
}

function openPreview(item) {
  previewItem = item;
  const modal = $('previewModal');
  const video = $('previewVideo');
  const audio = $('previewAudio');
  const errEl = $('previewError');

  destroyPreview();
  errEl.classList.add('hidden');
  modal.classList.remove('hidden');
  $('previewTitle').textContent = item.title;
  $('previewMeta').textContent = [item.format, item.qualityLabel, formatBytes(item.size), formatDuration(item.duration)]
    .filter(Boolean)
    .join(' • ');

  const isAudio = item.kind === 'audio';
  video.classList.toggle('hidden', isAudio);
  audio.classList.toggle('hidden', !isAudio);

  if (isAudio) {
    audio.src = item.url;
    audio.play().catch(() => {});
  } else if (item.kind === 'hls') {
    if (Hls.isSupported()) {
      previewHls = new Hls({ enableWorker: false });
      previewHls.loadSource(item.url);
      previewHls.attachMedia(video);
      previewHls.on(Hls.Events.MANIFEST_PARSED, () => video.play().catch(() => {}));
      previewHls.on(Hls.Events.ERROR, (_ev, data) => {
        if (data.fatal) {
          errEl.textContent = 'Preview unavailable (CORS or unsupported codec). Try downloading directly.';
          errEl.classList.remove('hidden');
        }
      });
    } else if (video.canPlayType('application/vnd.apple.mpegurl')) {
      video.src = item.url;
      video.play().catch(() => {});
    }
  } else if (item.kind === 'dash') {
    errEl.textContent = 'DASH live preview is available via Download or direct player.';
    errEl.classList.remove('hidden');
  } else {
    video.src = item.url;
    video.onerror = () => {
      errEl.textContent = 'Could not preview video (CORS or codec restriction).';
      errEl.classList.remove('hidden');
    };
    video.play().catch(() => {});
  }
}

function destroyPreview() {
  if (previewHls) {
    previewHls.destroy();
    previewHls = null;
  }
  const v = $('previewVideo');
  const a = $('previewAudio');
  v.pause();
  v.removeAttribute('src');
  v.load();
  a.pause();
  a.removeAttribute('src');
  a.load();
}

function renderActiveTaskBar(tasks) {
  const active = (tasks || []).filter((t) => t.status === 'downloading' || t.status === 'recording' || t.status === 'queued');
  const bar = $('activeDlBar');
  if (!active.length) {
    bar.classList.add('hidden');
    return;
  }
  bar.classList.remove('hidden');
  const top = active[0];
  $('activeDlLabel').textContent = `${active.length > 1 ? `[${active.length}] ` : ''}${top.title}`;
  $('activeDlPct').textContent = top.status === 'recording' ? 'LIVE' : `${top.progress || 0}%`;
  $('activeDlFill').style.width = top.status === 'recording' ? '100%' : `${top.progress || 0}%`;
  const parts = [top.phase || top.status];
  if (top.speed > 0) parts.push(formatSpeed(top.speed));
  if (top.downloadedBytes > 0) parts.push(formatBytes(top.downloadedBytes));
  $('activeDlMeta').textContent = parts.filter(Boolean).join(' • ');
}

function renderRecordingBanner(state) {
  isPageRecording = Boolean(state?.recording);
  const banner = $('recordingBanner');
  banner.classList.toggle('hidden', !isPageRecording);
  if (isPageRecording) {
    const dur = formatDuration(state.duration || 0) || '0:00';
    const size = formatBytes(state.bytes || 0);
    $('recText').textContent = `Recording • ${dur}${size ? ` • ${size}` : ''}`;
    $('btnRecordLabel').textContent = 'Stop Rec';
  } else {
    $('btnRecordLabel').textContent = 'Record Video';
  }
}

async function loadInitialState() {
  const params = new URLSearchParams(location.search);
  const forcedTabId = parseInt(params.get('tabId') || '', 10);
  let tab = null;
  if (Number.isFinite(forcedTabId) && forcedTabId >= 0) {
    currentTabId = forcedTabId;
    tab = await chrome.tabs.get(currentTabId).catch(() => null);
  } else {
    [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
    currentTabId = tab?.id ?? -1;
  }
  $('pageHost').textContent = tab?.url ? getDomain(tab.url) || 'Local Page' : 'Browser Page';

  const setRes = await chrome.runtime.sendMessage({ type: MSG.GET_SETTINGS });
  if (setRes?.ok) {
    settings = setRes.settings;
    applyTheme(settings.theme);
  }

  if (currentTabId >= 0) {
    const res = await chrome.runtime.sendMessage({ type: MSG.GET_TAB_MEDIA, tabId: currentTabId });
    if (res?.ok) {
      allItems = res.items || [];
      restrictedPage = Boolean(res.restricted);
      renderRecordingBanner(res.recording);
      renderMediaList();
    }
    // Also trigger a quick DOM rescan silently in case newly mounted video exists
    chrome.runtime.sendMessage({ type: MSG.RESCAN_TAB, tabId: currentTabId }).then((scanRes) => {
      if (scanRes?.ok && Array.isArray(scanRes.items)) {
        allItems = scanRes.items;
        renderMediaList();
      }
    }).catch(() => {});
  }

  const taskRes = await chrome.runtime.sendMessage({ type: MSG.GET_TASKS });
  if (taskRes?.ok) renderActiveTaskBar(taskRes.tasks);
}

// Event bindings
$('btnRescan').addEventListener('click', async () => {
  if (currentTabId < 0) return;
  const res = await chrome.runtime.sendMessage({ type: MSG.RESCAN_TAB, tabId: currentTabId });
  allItems = res?.items || allItems;
  renderMediaList();
  showToast(`Scanned page (${allItems.length} items)`);
});

$('btnEmptyRescan').addEventListener('click', () => $('btnRescan').click());
$('btnEmptyPaste').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: MSG.OPEN_DASHBOARD, hash: '#inspector' });
});

$('btnTheme').addEventListener('click', async () => {
  const isDark =
    document.documentElement.getAttribute('data-theme') === 'dark' ||
    (!document.documentElement.getAttribute('data-theme') &&
      window.matchMedia('(prefers-color-scheme: dark)').matches);
  const next = isDark ? 'light' : 'dark';
  settings.theme = next;
  applyTheme(next);
  await chrome.runtime.sendMessage({ type: MSG.SAVE_SETTINGS, partial: { theme: next } });
});

$('btnDashboard').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: MSG.OPEN_DASHBOARD });
});

$('btnViewQueue').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: MSG.OPEN_DASHBOARD, hash: '#downloads' });
});

document.querySelectorAll('#filterPills .pill').forEach((pill) => {
  pill.addEventListener('click', () => {
    document.querySelectorAll('#filterPills .pill').forEach((p) => p.classList.remove('active'));
    pill.classList.add('active');
    currentFilter = pill.dataset.filter;
    renderMediaList();
  });
});

$('sortSelect').addEventListener('change', (e) => {
  currentSort = e.target.value;
  renderMediaList();
});

$('searchInput').addEventListener('input', (e) => {
  searchQuery = e.target.value.trim();
  renderMediaList();
});

$('btnClearTab').addEventListener('click', async () => {
  if (currentTabId < 0) return;
  await chrome.runtime.sendMessage({ type: MSG.CLEAR_TAB_MEDIA, tabId: currentTabId });
  allItems = [];
  selectedIds.clear();
  renderMediaList();
  showToast('Cleared detected list');
});

$('btnBatchDownload').addEventListener('click', async () => {
  const chosen = allItems.filter((i) => selectedIds.has(i.id));
  if (!chosen.length) return;
  const payload = chosen.map((item) => getSelectedOptionForItem(item));
  const res = await chrome.runtime.sendMessage({ type: MSG.START_BATCH_DOWNLOAD, items: payload });
  if (res?.ok) {
    selectedIds.clear();
    renderMediaList();
    showToast(`Started ${payload.length} download(s)`);
  }
});

$('btnRecordPage').addEventListener('click', async () => {
  if (currentTabId < 0) return;
  if (isPageRecording) {
    await chrome.runtime.sendMessage({ type: MSG.STOP_PAGE_RECORD, tabId: currentTabId });
    return;
  }
  const res = await chrome.runtime.sendMessage({ type: MSG.START_PAGE_RECORD, tabId: currentTabId });
  if (res?.ok) {
    showToast('Recording active page video…');
  } else {
    showToast(res?.error || 'Could not record page video');
  }
});

$('btnStopPageRec').addEventListener('click', async () => {
  await chrome.runtime.sendMessage({ type: MSG.STOP_PAGE_RECORD, tabId: currentTabId });
});

$('btnClosePreview').addEventListener('click', () => {
  destroyPreview();
  $('previewModal').classList.add('hidden');
});

$('btnPreviewPip').addEventListener('click', async () => {
  const v = $('previewVideo');
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await v.requestPictureInPicture();
  } catch {
    showToast('Picture-in-Picture unavailable');
  }
});

$('btnPreviewCast').addEventListener('click', async () => {
  const v = $('previewVideo');
  if (v.remote && typeof v.remote.prompt === 'function') {
    try {
      await v.remote.prompt();
    } catch {
      showToast('No cast devices found or cancelled');
    }
  } else {
    // Try casting the page's video element instead
    const res = await chrome.tabs.sendMessage(currentTabId, { type: MSG.CAST_VIDEO }).catch(() => null);
    showToast(res?.ok ? 'Cast prompt opened' : (res?.error || 'Cast not supported in this browser'));
  }
});

$('btnPreviewDownload').addEventListener('click', async () => {
  if (!previewItem) return;
  const options = getSelectedOptionForItem(previewItem);
  await chrome.runtime.sendMessage({ type: MSG.START_DOWNLOAD, options });
  showToast('Download started');
});

// Live updates from background service worker
chrome.runtime.onMessage.addListener((msg) => {
  if (!msg || !msg.type) return;
  if (msg.type === MSG.MEDIA_UPDATED && msg.tabId === currentTabId) {
    const idx = allItems.findIndex((i) => i.id === msg.item.id);
    if (idx >= 0) allItems[idx] = msg.item;
    else allItems.unshift(msg.item);
    renderMediaList();
  }
  if (msg.type === MSG.TASKS_UPDATED) {
    renderActiveTaskBar(msg.tasks);
  }
  if (msg.type === MSG.RECORDING_UPDATED && msg.tabId === currentTabId) {
    renderRecordingBanner(msg.state);
    if (msg.state?.saved) showToast(`Saved recording: ${msg.state.filename}`);
  }
});

loadInitialState();
