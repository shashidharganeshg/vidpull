import Hls from 'hls.js';
import { MSG } from '../shared/constants.js';
import {
  escapeHtml,
  formatBitrate,
  formatBytes,
  formatDuration,
  formatEta,
  formatSpeed,
  getDomain,
  getFilenameFromUrl,
  joinDownloadPath,
  relativeTime,
  sanitizeSubfolder
} from '../shared/utils.js';

const $ = (id) => document.getElementById(id);
let inspectorHls = null;
let currentInspectedUrl = '';
let currentTasks = [];
let currentHistory = [];

function applyTheme(theme) {
  if (theme === 'dark' || theme === 'light') {
    document.documentElement.setAttribute('data-theme', theme);
  } else {
    document.documentElement.removeAttribute('data-theme');
  }
}

function switchTab(tab) {
  document.querySelectorAll('.nav-item').forEach((el) => {
    el.classList.toggle('active', el.dataset.tab === tab);
  });
  document.querySelectorAll('.panel').forEach((p) => {
    p.classList.toggle('hidden', p.id !== `panel-${tab}`);
  });
  if (location.hash !== `#${tab}`) {
    history.replaceState(null, '', `#${tab}`);
  }
}

function renderTasks(tasks) {
  currentTasks = tasks || [];
  const activeCount = currentTasks.filter(
    (t) => t.status === 'downloading' || t.status === 'recording' || t.status === 'queued'
  ).length;
  const badge = $('navActiveCount');
  badge.textContent = activeCount;
  badge.classList.toggle('hidden', activeCount === 0);

  const container = $('tasksContainer');
  if (!currentTasks.length) {
    container.innerHTML = `
      <div class="empty-box">
        <strong>No active downloads</strong>
        Detected videos, HLS/DASH streams, and live recordings started from the popup or Stream Inspector appear here.
      </div>`;
    return;
  }

  container.innerHTML = currentTasks
    .map((t) => {
      const statusBadgeClass =
        t.status === 'completed'
          ? 'badge-green'
          : t.status === 'error'
            ? 'badge-red'
            : t.status === 'recording'
              ? 'badge-red'
              : t.status === 'paused'
                ? 'badge-amber'
                : 'badge-accent';

      const pct = t.status === 'completed' ? 100 : t.status === 'recording' ? 100 : (t.progress || 0);
      const fillClass = t.status === 'completed' ? 'completed' : t.status === 'recording' ? 'recording' : '';

      const meta = [];
      if (t.format) meta.push(`<span class="badge">${escapeHtml(t.format)}</span>`);
      if (t.qualityLabel) meta.push(`<span class="badge badge-accent">${escapeHtml(t.qualityLabel)}</span>`);
      meta.push(`<span class="badge ${statusBadgeClass}">${escapeHtml(t.status.toUpperCase())}</span>`);
      if (t.downloadedBytes > 0) {
        const sizeText =
          t.totalBytes > 0 ? `${formatBytes(t.downloadedBytes)} / ${formatBytes(t.totalBytes)}` : formatBytes(t.downloadedBytes);
        meta.push(`<span>${escapeHtml(sizeText)}</span>`);
      }
      if (t.speed > 0 && t.status === 'downloading') meta.push(`<span>${escapeHtml(formatSpeed(t.speed))}</span>`);
      if (t.eta > 0 && t.status === 'downloading') meta.push(`<span>${escapeHtml(formatEta(t.eta))}</span>`);
      if (t.elapsed > 0 && t.status === 'recording') meta.push(`<span>${escapeHtml(formatDuration(t.elapsed))}</span>`);

      const buttons = [];
      if (t.status === 'recording') {
        buttons.push(`<button class="btn btn-sm btn-danger" data-task-action="stop-rec" data-id="${t.id}">Stop &amp; Save</button>`);
      } else if (t.status === 'downloading') {
        buttons.push(`<button class="btn btn-sm btn-secondary" data-task-action="pause" data-id="${t.id}">Pause</button>`);
        buttons.push(`<button class="btn btn-sm btn-danger-outline" data-task-action="cancel" data-id="${t.id}">Cancel</button>`);
      } else if (t.status === 'paused') {
        buttons.push(`<button class="btn btn-sm btn-primary" data-task-action="resume" data-id="${t.id}">Resume</button>`);
        buttons.push(`<button class="btn btn-sm btn-danger-outline" data-task-action="cancel" data-id="${t.id}">Cancel</button>`);
      } else if (t.status === 'error' || t.status === 'cancelled') {
        buttons.push(`<button class="btn btn-sm btn-primary" data-task-action="retry" data-id="${t.id}">Retry</button>`);
      }

      return `
        <div class="card task-card">
          <div class="task-top">
            <div style="min-width:0;flex:1">
              <div class="task-title">${escapeHtml(t.filename || t.title)}</div>
              <div class="task-meta">${meta.join('')}</div>
            </div>
            <div class="task-actions">${buttons.join('')}</div>
          </div>
          <div class="progress-track">
            <div class="progress-fill ${fillClass}" style="width:${pct}%"></div>
          </div>
          <div class="task-meta">
            <span>${escapeHtml(t.error || t.phase || '')}</span>
            ${t.status === 'downloading' ? `<span style="margin-left:auto;font-weight:700">${pct}%</span>` : ''}
          </div>
        </div>`;
    })
    .join('');

  container.querySelectorAll('[data-task-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const action = btn.dataset.taskAction;
      const map = {
        pause: MSG.PAUSE_TASK,
        resume: MSG.RESUME_TASK,
        cancel: MSG.CANCEL_TASK,
        retry: MSG.RETRY_TASK,
        'stop-rec': MSG.STOP_LIVE_RECORD
      };
      if (map[action]) {
        await chrome.runtime.sendMessage({ type: map[action], taskId: id });
      }
    });
  });
}

function renderHistory(items) {
  currentHistory = items || [];
  const q = $('historySearch').value.trim().toLowerCase();
  const filtered = q
    ? currentHistory.filter(
        (h) =>
          (h.title || '').toLowerCase().includes(q) ||
          (h.filename || '').toLowerCase().includes(q) ||
          (h.format || '').toLowerCase().includes(q) ||
          (h.pageUrl || '').toLowerCase().includes(q)
      )
    : currentHistory;

  const container = $('historyContainer');
  if (!filtered.length) {
    container.innerHTML = `
      <div class="empty-box">
        <strong>No download history</strong>
        Completed downloads and saved recordings will appear here.
      </div>`;
    return;
  }

  container.innerHTML = filtered
    .map(
      (h) => `
      <div class="card history-row">
        <div class="history-info">
          <div class="history-title">${escapeHtml(h.filename || h.title)}</div>
          <div class="history-sub">
            <span class="badge badge-accent">${escapeHtml(h.format || 'VIDEO')}</span>
            ${h.qualityLabel ? `<span class="badge">${escapeHtml(h.qualityLabel)}</span>` : ''}
            ${h.size > 0 ? `<span>${escapeHtml(formatBytes(h.size))}</span>` : ''}
            ${h.pageUrl ? `<span>${escapeHtml(getDomain(h.pageUrl))}</span>` : ''}
            <span>${escapeHtml(relativeTime(h.savedAt || Date.now()))}</span>
          </div>
        </div>
        <div class="task-actions">
          <button class="btn btn-sm btn-secondary" data-hist-action="redownload" data-id="${h.id}">Re-download</button>
          <button class="btn btn-sm btn-danger-outline" data-hist-action="delete" data-id="${h.id}">Delete</button>
        </div>
      </div>`
    )
    .join('');

  container.querySelectorAll('[data-hist-action]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.id;
      const item = currentHistory.find((x) => x.id === id);
      if (!item) return;
      if (btn.dataset.histAction === 'delete') {
        await chrome.runtime.sendMessage({ type: MSG.DELETE_HISTORY_ITEM, id });
      } else if (btn.dataset.histAction === 'redownload') {
        await chrome.runtime.sendMessage({
          type: MSG.START_DOWNLOAD,
          options: {
            url: item.url,
            kind: (item.format || '').toLowerCase() === 'hls' ? 'hls' : (item.format || '').toLowerCase() === 'dash' ? 'dash' : 'video',
            title: item.title,
            qualityLabel: item.qualityLabel,
            pageUrl: item.pageUrl
          }
        });
        switchTab('downloads');
      }
    });
  });
}

async function runInspector() {
  const url = $('inspectUrlInput').value.trim();
  if (!url) return;
  currentInspectedUrl = url;
  const statusEl = $('inspectorStatus');
  const resultEl = $('inspectorResult');
  statusEl.className = 'inspector-status';
  statusEl.textContent = 'Inspecting URL…';
  statusEl.classList.remove('hidden');
  resultEl.classList.add('hidden');

  if (inspectorHls) {
    inspectorHls.destroy();
    inspectorHls = null;
  }

  const isHls = /\.m3u8(\?|$)/i.test(url);
  const isDash = /\.mpd(\?|$)/i.test(url);

  if (!isHls && !isDash) {
    // Direct media preview
    statusEl.classList.add('hidden');
    resultEl.classList.remove('hidden');
    const v = $('inspectorVideo');
    v.src = url;
    $('inspectorMeta').textContent = `Direct media • ${getFilenameFromUrl(url)}`;
    $('btnInspectorLiveRec').classList.add('hidden');
    $('inspectorVariants').innerHTML = `
      <div class="variant-card">
        <div class="variant-quality">Direct File</div>
        <div class="variant-sub">${escapeHtml(getDomain(url))}</div>
        <button class="btn btn-sm btn-primary" id="btnDirectVarDl">Download File</button>
      </div>`;
    $('btnDirectVarDl').addEventListener('click', () => {
      chrome.runtime.sendMessage({
        type: MSG.START_DOWNLOAD,
        options: { url, kind: 'video', title: getFilenameFromUrl(url) }
      });
      switchTab('downloads');
    });
    return;
  }

  const res = await chrome.runtime.sendMessage({ type: MSG.INSPECT_MANIFEST, url });
  if (!res?.ok) {
    statusEl.className = 'inspector-status error';
    statusEl.textContent = `Error: ${res?.error || 'Could not parse manifest'}`;
    return;
  }

  const data = res.data;
  statusEl.classList.add('hidden');
  resultEl.classList.remove('hidden');

  const meta = [
    data.kind.toUpperCase(),
    data.isLive ? 'LIVE STREAM' : data.totalDuration ? formatDuration(data.totalDuration) : 'VOD',
    data.hasDrm ? 'DRM Protected' : 'Downloadable',
    data.isMaster ? `${data.variants.length} variant(s)` : `${data.segments.length} segments`
  ];
  $('inspectorMeta').textContent = meta.join(' • ');
  $('btnInspectorLiveRec').classList.toggle('hidden', !data.isLive || data.hasDrm);

  const v = $('inspectorVideo');
  if (data.kind === 'hls' && Hls.isSupported()) {
    inspectorHls = new Hls({ enableWorker: false });
    inspectorHls.loadSource(url);
    inspectorHls.attachMedia(v);
  } else {
    v.removeAttribute('src');
    v.load();
  }

  const grid = $('inspectorVariants');
  const cards = [];

  if (data.variants && data.variants.length) {
    data.variants.forEach((variant) => {
      cards.push(`
        <div class="variant-card">
          <div class="variant-quality">${escapeHtml(variant.qualityLabel)}</div>
          <div class="variant-sub">${escapeHtml([variant.resolution, formatBitrate(variant.bandwidth), variant.codecs].filter(Boolean).join(' • '))}</div>
          <button class="btn btn-sm btn-primary" data-dl-kind="${data.kind}" data-dl-url="${escapeHtml(data.kind === 'dash' ? url : variant.url)}" data-dl-rep="${escapeHtml(variant.representationId || '')}" data-dl-q="${escapeHtml(variant.qualityLabel)}" ${data.hasDrm ? 'disabled' : ''}>
            Download ${escapeHtml(data.kind === 'hls' ? 'MP4' : 'Track')}
          </button>
        </div>`);
    });
  } else if (data.segments && data.segments.length) {
    cards.push(`
      <div class="variant-card">
        <div class="variant-quality">${data.isLive ? 'Live Stream' : 'Single Stream'}</div>
        <div class="variant-sub">${data.segments.length} segments • ${formatDuration(data.totalDuration)}</div>
        <button class="btn btn-sm btn-primary" data-dl-kind="hls" data-dl-url="${escapeHtml(url)}" data-dl-q="Best" ${data.hasDrm ? 'disabled' : ''}>
          ${data.isLive ? 'Record Live MP4' : 'Download MP4'}
        </button>
      </div>`);
  }

  if (data.audioTracks && data.audioTracks.length) {
    data.audioTracks.forEach((track) => {
      cards.push(`
        <div class="variant-card">
          <div class="variant-quality">🎵 ${escapeHtml(track.name || track.lang || 'Audio')}</div>
          <div class="variant-sub">${escapeHtml([track.lang, formatBitrate(track.bandwidth)].filter(Boolean).join(' • '))}</div>
          <button class="btn btn-sm btn-secondary" data-dl-kind="${data.kind}" data-dl-url="${escapeHtml(data.kind === 'dash' ? url : track.url)}" data-dl-rep="${escapeHtml(track.representationId || '')}" data-dl-q="${escapeHtml(track.name || 'Audio')}" data-dl-audio="1" ${data.hasDrm ? 'disabled' : ''}>
            Download Audio
          </button>
        </div>`);
    });
  }

  grid.innerHTML = cards.join('');
  grid.querySelectorAll('[data-dl-kind]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const options = {
        url: btn.dataset.dlUrl,
        kind: btn.dataset.dlKind,
        representationId: btn.dataset.dlRep,
        isAudioOnly: btn.dataset.dlAudio === '1',
        qualityLabel: btn.dataset.dlQ,
        title: getFilenameFromUrl(url)
      };
      if (data.isLive) {
        chrome.runtime.sendMessage({ type: MSG.START_LIVE_RECORD, options });
      } else {
        chrome.runtime.sendMessage({ type: MSG.START_DOWNLOAD, options });
      }
      switchTab('downloads');
    });
  });
}

function updatePathPreview() {
  const el = $('pathPreview');
  if (!el) return;
  if ($('setAskSaveLocation').checked) {
    el.textContent = 'Ask every time (Save As dialog)';
    return;
  }
  const sub = sanitizeSubfolder($('setSubfolder').value);
  el.textContent = `Downloads/${joinDownloadPath(sub, 'sample_1080p.mp4')}`;
}

async function loadSettings() {
  const res = await chrome.runtime.sendMessage({ type: MSG.GET_SETTINGS });
  if (!res?.ok) return;
  const s = res.settings;
  applyTheme(s.theme);
  $('setTheme').value = s.theme;
  $('setConcurrency').value = s.concurrency;
  $('setHlsFormat').value = s.hlsOutputFormat;
  $('setTemplate').value = s.filenameTemplate;
  $('setSubfolder').value = s.downloadSubfolder || '';
  $('setAskSaveLocation').checked = Boolean(s.askSaveLocation);
  $('setMinSize').value = Math.round((s.minFileSizeBytes || 0) / 1024);
  $('setAutoDetect').checked = Boolean(s.autoDetect);
  $('setParallelDirect').checked = Boolean(s.useParallelForDirect);
  $('setNotifications').checked = Boolean(s.showNotifications);
  updatePathPreview();
}

// Event bindings
document.querySelectorAll('.nav-item').forEach((btn) => {
  btn.addEventListener('click', () => switchTab(btn.dataset.tab));
});

$('btnClearCompleted').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: MSG.CLEAR_COMPLETED_TASKS });
});

$('historySearch').addEventListener('input', () => renderHistory(currentHistory));
$('btnClearHistory').addEventListener('click', () => {
  chrome.runtime.sendMessage({ type: MSG.CLEAR_HISTORY });
});

$('btnInspectUrl').addEventListener('click', runInspector);
$('inspectUrlInput').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') runInspector();
});

$('btnInspectorDirectDl').addEventListener('click', () => {
  const url = $('inspectUrlInput').value.trim();
  if (!url) return;
  const kind = /\.m3u8(\?|$)/i.test(url) ? 'hls' : /\.mpd(\?|$)/i.test(url) ? 'dash' : 'video';
  chrome.runtime.sendMessage({
    type: MSG.START_DOWNLOAD,
    options: { url, kind, title: getFilenameFromUrl(url) }
  });
  switchTab('downloads');
});

$('btnInspectorPip').addEventListener('click', async () => {
  try {
    if (document.pictureInPictureElement) await document.exitPictureInPicture();
    else await $('inspectorVideo').requestPictureInPicture();
  } catch {}
});

$('btnInspectorCast').addEventListener('click', async () => {
  const v = $('inspectorVideo');
  if (v.remote && typeof v.remote.prompt === 'function') {
    await v.remote.prompt().catch(() => {});
  }
});

$('btnInspectorLiveRec').addEventListener('click', () => {
  if (!currentInspectedUrl) return;
  chrome.runtime.sendMessage({
    type: MSG.START_LIVE_RECORD,
    options: { url: currentInspectedUrl, title: getFilenameFromUrl(currentInspectedUrl) }
  });
  switchTab('downloads');
});

$('setSubfolder').addEventListener('input', updatePathPreview);
$('setAskSaveLocation').addEventListener('change', updatePathPreview);
$('btnOpenBrowserDownloads').addEventListener('click', () => {
  chrome.tabs.create({ url: 'chrome://settings/downloads' });
});

$('btnSaveSettings').addEventListener('click', async () => {
  const cleanSubfolder = sanitizeSubfolder($('setSubfolder').value);
  $('setSubfolder').value = cleanSubfolder;
  const partial = {
    theme: $('setTheme').value,
    concurrency: Math.max(1, Math.min(12, parseInt($('setConcurrency').value, 10) || 6)),
    hlsOutputFormat: $('setHlsFormat').value,
    filenameTemplate: $('setTemplate').value.trim() || '{title}_{quality}',
    downloadSubfolder: cleanSubfolder,
    askSaveLocation: $('setAskSaveLocation').checked,
    minFileSizeBytes: Math.max(0, parseInt($('setMinSize').value, 10) || 0) * 1024,
    autoDetect: $('setAutoDetect').checked,
    useParallelForDirect: $('setParallelDirect').checked,
    showNotifications: $('setNotifications').checked
  };
  await chrome.runtime.sendMessage({ type: MSG.SAVE_SETTINGS, partial });
  applyTheme(partial.theme);
  updatePathPreview();
  const msg = $('settingsSavedMsg');
  msg.classList.remove('hidden');
  setTimeout(() => msg.classList.add('hidden'), 1800);
});

chrome.runtime.onMessage.addListener((msg) => {
  if (msg?.type === MSG.TASKS_UPDATED) renderTasks(msg.tasks);
  if (msg?.type === MSG.HISTORY_UPDATED) renderHistory(msg.history);
});

async function init() {
  const initialTab = location.hash.replace('#', '');
  if (['downloads', 'history', 'inspector', 'settings'].includes(initialTab)) {
    switchTab(initialTab);
  }
  await loadSettings();
  const [taskRes, histRes] = await Promise.all([
    chrome.runtime.sendMessage({ type: MSG.GET_TASKS }),
    chrome.runtime.sendMessage({ type: MSG.GET_HISTORY })
  ]);
  if (taskRes?.ok) renderTasks(taskRes.tasks);
  if (histRes?.ok) renderHistory(histRes.history);
}

init();
