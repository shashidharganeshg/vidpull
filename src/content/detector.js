// Content script: scans DOM for media elements, metadata, supports MediaRecorder live video capture & Remote Playback casting.
(() => {
  if (window.__vidpullLoaded) return;
  window.__vidpullLoaded = true;

  const MSG = {
    DOM_MEDIA_FOUND: 'DOM_MEDIA_FOUND',
    SCAN_DOM: 'SCAN_DOM',
    START_MEDIA_RECORDER: 'START_MEDIA_RECORDER',
    STOP_MEDIA_RECORDER: 'STOP_MEDIA_RECORDER',
    PAGE_RECORDING_STATE: 'PAGE_RECORDING_STATE',
    PAGE_RECORDING_SAVE: 'PAGE_RECORDING_SAVE',
    CAST_VIDEO: 'CAST_VIDEO'
  };

  let activeRecorder = null;
  let recordedChunks = [];
  let recordTimer = null;
  let recordStartTs = 0;
  let recordTitle = '';

  const seenUrls = new Set();

  function safeAbsUrl(raw) {
    if (!raw || raw.startsWith('blob:') || raw.startsWith('data:') || raw.startsWith('javascript:')) {
      return null;
    }
    try {
      return new URL(raw, document.baseURI).toString();
    } catch {
      return null;
    }
  }

  function guessTitle(el) {
    return (
      el?.getAttribute?.('title') ||
      el?.getAttribute?.('aria-label') ||
      document.querySelector('meta[property="og:title"]')?.content ||
      document.title ||
      'video'
    ).trim();
  }

  function scanDomMedia(forceReport = false) {
    const found = [];

    const addItem = (item) => {
      if (!item || !item.url) return;
      if (!forceReport && seenUrls.has(item.url)) return;
      seenUrls.add(item.url);
      found.push(item);
    };

    // 1. <video> elements & nested <source>
    document.querySelectorAll('video').forEach((video) => {
      const poster = video.poster ? safeAbsUrl(video.poster) : '';
      const width = video.videoWidth || 0;
      const height = video.videoHeight || 0;
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
      const title = guessTitle(video);

      const candidates = [video.currentSrc, video.getAttribute('src')];
      video.querySelectorAll('source').forEach((srcEl) => {
        candidates.push(srcEl.src || srcEl.getAttribute('src'));
      });

      candidates.forEach((raw) => {
        const url = safeAbsUrl(raw);
        if (!url) return;
        const typeAttr = (video.querySelector(`source[src="${raw}"]`)?.type || '').toLowerCase();
        addItem({
          url,
          kind: /\.m3u8(\?|$)/i.test(url) ? 'hls' : /\.mpd(\?|$)/i.test(url) ? 'dash' : 'video',
          mimeType: typeAttr,
          title,
          thumbnail: poster,
          width,
          height,
          duration,
          pageUrl: location.href,
          pageTitle: document.title,
          source: 'dom-video'
        });
      });
    });

    // 2. <audio> elements & nested <source>
    document.querySelectorAll('audio').forEach((audio) => {
      const duration = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration : 0;
      const title = guessTitle(audio);
      const candidates = [audio.currentSrc, audio.getAttribute('src')];
      audio.querySelectorAll('source').forEach((srcEl) => {
        candidates.push(srcEl.src || srcEl.getAttribute('src'));
      });
      candidates.forEach((raw) => {
        const url = safeAbsUrl(raw);
        if (!url) return;
        addItem({
          url,
          kind: 'audio',
          mimeType: '',
          title,
          thumbnail: '',
          width: 0,
          height: 0,
          duration,
          pageUrl: location.href,
          pageTitle: document.title,
          source: 'dom-audio'
        });
      });
    });

    // 3. OpenGraph & Twitter video meta tags
    const metaPoster =
      document.querySelector('meta[property="og:image"]')?.content ||
      document.querySelector('meta[name="twitter:image"]')?.content ||
      '';
    document
      .querySelectorAll(
        'meta[property="og:video"], meta[property="og:video:url"], meta[property="og:video:secure_url"], meta[name="twitter:player:stream"]'
      )
      .forEach((meta) => {
        const url = safeAbsUrl(meta.content);
        if (!url) return;
        if (!/\.(mp4|webm|m3u8|mpd|mov|m4v)(\?|$)/i.test(url)) return;
        addItem({
          url,
          kind: /\.m3u8(\?|$)/i.test(url) ? 'hls' : /\.mpd(\?|$)/i.test(url) ? 'dash' : 'video',
          mimeType: '',
          title: document.querySelector('meta[property="og:title"]')?.content || document.title,
          thumbnail: metaPoster ? safeAbsUrl(metaPoster) : '',
          width: 0,
          height: 0,
          duration: 0,
          pageUrl: location.href,
          pageTitle: document.title,
          source: 'meta-og'
        });
      });

    // 4. Direct media hyperlinks inside player containers / downloadable anchors
    document.querySelectorAll('a[href]').forEach((a) => {
      const href = a.getAttribute('href') || '';
      if (!/\.(mp4|webm|mov|mkv|m3u8|mpd|mp3|m4a|wav|flac)(\?|$)/i.test(href)) return;
      const url = safeAbsUrl(href);
      if (!url) return;
      const lower = url.toLowerCase();
      const kind = lower.includes('.m3u8')
        ? 'hls'
        : lower.includes('.mpd')
          ? 'dash'
          : /\.(mp3|m4a|wav|flac|ogg|opus)(\?|$)/.test(lower)
            ? 'audio'
            : 'video';
      addItem({
        url,
        kind,
        mimeType: '',
        title: (a.textContent || a.getAttribute('download') || document.title).trim().slice(0, 80),
        thumbnail: '',
        width: 0,
        height: 0,
        duration: 0,
        pageUrl: location.href,
        pageTitle: document.title,
        source: 'dom-link'
      });
    });

    // 5. JSON-LD VideoObject
    document.querySelectorAll('script[type="application/ld+json"]').forEach((script) => {
      try {
        const data = JSON.parse(script.textContent || '{}');
        const list = Array.isArray(data) ? data : [data];
        list.forEach((obj) => {
          if (obj && obj['@type'] === 'VideoObject' && obj.contentUrl) {
            const url = safeAbsUrl(obj.contentUrl);
            if (!url) return;
            addItem({
              url,
              kind: /\.m3u8(\?|$)/i.test(url) ? 'hls' : /\.mpd(\?|$)/i.test(url) ? 'dash' : 'video',
              mimeType: '',
              title: obj.name || document.title,
              thumbnail: typeof obj.thumbnailUrl === 'string' ? safeAbsUrl(obj.thumbnailUrl) : '',
              width: 0,
              height: 0,
              duration: 0,
              pageUrl: location.href,
              pageTitle: document.title,
              source: 'json-ld'
            });
          }
        });
      } catch {
        // ignore invalid JSON-LD
      }
    });

    const hasPlayableVideo = document.querySelectorAll('video').length > 0;

    if (found.length > 0 || forceReport) {
      chrome.runtime.sendMessage({
        type: MSG.DOM_MEDIA_FOUND,
        items: found,
        hasPlayableVideo,
        pageUrl: location.href,
        pageTitle: document.title
      }).catch(() => {});
    }
    return { count: found.length, hasPlayableVideo };
  }

  function findBestVideoElement() {
    const videos = Array.from(document.querySelectorAll('video'));
    if (!videos.length) return null;
    // Prefer actively playing, largest video
    videos.sort((a, b) => {
      const aPlaying = !a.paused && !a.ended ? 1 : 0;
      const bPlaying = !b.paused && !b.ended ? 1 : 0;
      if (aPlaying !== bPlaying) return bPlaying - aPlaying;
      const aArea = a.clientWidth * a.clientHeight;
      const bArea = b.clientWidth * b.clientHeight;
      return bArea - aArea;
    });
    return videos[0];
  }

  function getSupportedRecorderMime() {
    const candidates = [
      'video/webm;codecs=vp9,opus',
      'video/webm;codecs=vp8,opus',
      'video/webm;codecs=h264,opus',
      'video/webm'
    ];
    for (const mime of candidates) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(mime)) {
        return mime;
      }
    }
    return '';
  }

  function startPageRecording() {
    if (activeRecorder && activeRecorder.state === 'recording') {
      return { ok: true, alreadyRecording: true };
    }
    const video = findBestVideoElement();
    if (!video) {
      return { ok: false, error: 'No <video> element found on this page.' };
    }
    const captureFn = video.captureStream || video.mozCaptureStream;
    if (typeof captureFn !== 'function') {
      return { ok: false, error: 'This browser does not support video.captureStream().' };
    }

    try {
      const stream = captureFn.call(video);
      const mimeType = getSupportedRecorderMime();
      recordedChunks = [];
      recordStartTs = Date.now();
      recordTitle = guessTitle(video);

      activeRecorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      activeRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          recordedChunks.push(ev.data);
        }
      };

      activeRecorder.onstop = () => {
        clearInterval(recordTimer);
        recordTimer = null;
        const totalBytes = recordedChunks.reduce((s, c) => s + c.size, 0);
        const blob = new Blob(recordedChunks, { type: mimeType || 'video/webm' });
        const durationSec = Math.round((Date.now() - recordStartTs) / 1000);
        const blobUrl = URL.createObjectURL(blob);

        // Trigger instant local download directly from page context (works even for big recordings)
        const filename = `${recordTitle.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').slice(0, 70) || 'recording'}_${Date.now()}.webm`;
        const a = document.createElement('a');
        a.href = blobUrl;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(blobUrl), 60_000);

        chrome.runtime.sendMessage({
          type: MSG.PAGE_RECORDING_STATE,
          recording: false,
          bytes: totalBytes,
          duration: durationSec,
          filename,
          saved: true
        }).catch(() => {});
        activeRecorder = null;
      };

      activeRecorder.start(1000);
      if (video.paused) {
        video.play().catch(() => {});
      }

      chrome.runtime.sendMessage({
        type: MSG.PAGE_RECORDING_STATE,
        recording: true,
        bytes: 0,
        duration: 0,
        title: recordTitle
      }).catch(() => {});

      recordTimer = setInterval(() => {
        const bytes = recordedChunks.reduce((s, c) => s + c.size, 0);
        chrome.runtime.sendMessage({
          type: MSG.PAGE_RECORDING_STATE,
          recording: true,
          bytes,
          duration: Math.round((Date.now() - recordStartTs) / 1000),
          title: recordTitle
        }).catch(() => {});
      }, 1000);

      return { ok: true, recording: true, title: recordTitle };
    } catch (err) {
      return { ok: false, error: err?.message || 'Unable to record this video (it may be cross-origin or DRM protected).' };
    }
  }

  function stopPageRecording() {
    if (activeRecorder && activeRecorder.state === 'recording') {
      activeRecorder.stop();
      return { ok: true, stopping: true };
    }
    return { ok: false, error: 'No active page recording.' };
  }

  async function castPageVideo() {
    const video = findBestVideoElement();
    if (!video) return { ok: false, error: 'No <video> element found.' };
    if (video.remote && typeof video.remote.prompt === 'function') {
      try {
        await video.remote.prompt();
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err?.message || 'Cast prompt dismissed or no devices found.' };
      }
    }
    return { ok: false, error: 'Remote Playback / Cast API not available on this video.' };
  }

  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (!msg || !msg.type) return;
    if (msg.type === MSG.SCAN_DOM) {
      sendResponse(scanDomMedia(true));
      return true;
    }
    if (msg.type === MSG.START_MEDIA_RECORDER) {
      sendResponse(startPageRecording());
      return true;
    }
    if (msg.type === MSG.STOP_MEDIA_RECORDER) {
      sendResponse(stopPageRecording());
      return true;
    }
    if (msg.type === MSG.CAST_VIDEO) {
      castPageVideo().then(sendResponse);
      return true;
    }
  });

  // Initial scan + observe dynamically injected video/audio tags
  scanDomMedia(false);

  let rescanTimer = null;
  const observer = new MutationObserver(() => {
    clearTimeout(rescanTimer);
    rescanTimer = setTimeout(() => scanDomMedia(false), 600);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });

  // Also re-scan once video metadata loads
  document.addEventListener(
    'loadedmetadata',
    (e) => {
      if (e.target && (e.target.tagName === 'VIDEO' || e.target.tagName === 'AUDIO')) {
        scanDomMedia(true);
      }
    },
    true
  );
})();
