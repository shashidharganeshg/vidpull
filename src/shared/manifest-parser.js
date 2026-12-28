import { DRM_MARKERS } from './constants.js';
import { getQualityLabel, resolveUrl } from './utils.js';

function parseAttributes(attrStr) {
  const attrs = {};
  const re = /([A-Z0-9-]+)=(?:"([^"]*)"|([^,]*))/gi;
  let match;
  while ((match = re.exec(attrStr)) !== null) {
    attrs[match[1].toUpperCase()] = match[2] !== undefined ? match[2] : match[3];
  }
  return attrs;
}

function hasDrmMarker(text) {
  const lower = String(text || '').toLowerCase();
  return DRM_MARKERS.some((m) => lower.includes(m.toLowerCase()));
}

function detectDashDrm(text) {
  const lower = String(text || '').toLowerCase();
  const systems = [];
  if (lower.includes('edef8ba9-79d6-4ace-a3c8-27dcd51d21ed') || lower.includes('com.widevine')) {
    systems.push('Widevine');
  }
  if (lower.includes('9a04f079-9840-4286-ab92-e65be0885f95') || lower.includes('com.microsoft.playready')) {
    systems.push('PlayReady');
  }
  if (lower.includes('94ce86fb-07ff-4f43-adb8-93d2fa968ca2') || lower.includes('com.apple.streamingkeydelivery')) {
    systems.push('FairPlay');
  }
  if (lower.includes('e2719d58-a985-b3c9-781a-b030af78d30e') || lower.includes('org.w3.clearkey')) {
    systems.push('ClearKey');
  }
  const hasCenc =
    /<cenc:pssh\b/i.test(text) ||
    /\bcenc:default_kid=/i.test(text) ||
    /<ContentProtection\b[^>]*\bvalue="(?:cenc|cbcs|cens|cbc1)"/i.test(text);

  if (systems.length === 0 && hasCenc) {
    systems.push('CENC');
  }
  return {
    hasDrm: systems.length > 0 || hasDrmMarker(text),
    drmSystem: systems.join(' / ')
  };
}

export function parseHlsManifest(text, manifestUrl) {
  const lines = String(text || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (!lines.length || !lines[0].startsWith('#EXTM3U')) {
    throw new Error('Invalid HLS manifest (missing #EXTM3U header)');
  }

  const isMaster = lines.some((l) => l.startsWith('#EXT-X-STREAM-INF:'));
  const hasDrm = hasDrmMarker(text) || lines.some((l) => {
    if (!l.startsWith('#EXT-X-KEY:')) return false;
    const attrs = parseAttributes(l.slice('#EXT-X-KEY:'.length));
    const method = (attrs.METHOD || '').toUpperCase();
    return method && method !== 'NONE' && method !== 'AES-128';
  });

  if (isMaster) {
    const audioTracks = [];
    const subtitles = [];
    const variants = [];

    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (line.startsWith('#EXT-X-MEDIA:')) {
        const attrs = parseAttributes(line.slice('#EXT-X-MEDIA:'.length));
        const type = (attrs.TYPE || '').toUpperCase();
        const url = attrs.URI ? resolveUrl(manifestUrl, attrs.URI) : '';
        if (type === 'AUDIO' && url) {
          audioTracks.push({
            id: `audio-${audioTracks.length}`,
            groupId: attrs['GROUP-ID'] || '',
            name: attrs.NAME || attrs.LANGUAGE || 'Audio',
            lang: attrs.LANGUAGE || '',
            isDefault: attrs.DEFAULT === 'YES',
            url
          });
        } else if (type === 'SUBTITLES' && url) {
          subtitles.push({
            groupId: attrs['GROUP-ID'] || '',
            name: attrs.NAME || attrs.LANGUAGE || 'Subtitles',
            lang: attrs.LANGUAGE || '',
            url
          });
        }
      } else if (line.startsWith('#EXT-X-STREAM-INF:')) {
        const attrs = parseAttributes(line.slice('#EXT-X-STREAM-INF:'.length));
        let nextLine = '';
        for (let j = i + 1; j < lines.length; j++) {
          if (!lines[j].startsWith('#')) {
            nextLine = lines[j];
            i = j;
            break;
          }
        }
        if (!nextLine) continue;

        let width = 0;
        let height = 0;
        if (attrs.RESOLUTION) {
          const [w, h] = attrs.RESOLUTION.split('x').map((n) => parseInt(n, 10) || 0);
          width = w;
          height = h;
        }
        const bandwidth = parseInt(attrs.BANDWIDTH || attrs['AVERAGE-BANDWIDTH'] || '0', 10) || 0;
        const frameRate = attrs['FRAME-RATE'] ? parseFloat(attrs['FRAME-RATE']) : 0;
        const codecs = attrs.CODECS || '';
        const qualityLabel = getQualityLabel(width, height, bandwidth) || 'Stream';

        variants.push({
          id: `hls-${variants.length}`,
          type: 'hls',
          url: resolveUrl(manifestUrl, nextLine),
          width,
          height,
          resolution: width && height ? `${width}x${height}` : '',
          qualityLabel,
          bandwidth,
          frameRate,
          codecs,
          audioGroup: attrs.AUDIO || '',
          isAudioOnly: !width && !height && /^mp4a|^ac-3|^ec-3|^opus/i.test(codecs)
        });
      }
    }

    // Sort highest quality first
    variants.sort((a, b) => (b.height - a.height) || (b.bandwidth - a.bandwidth));

    return {
      kind: 'hls',
      isMaster: true,
      isLive: false,
      hasDrm,
      url: manifestUrl,
      variants,
      audioTracks,
      subtitles,
      segments: [],
      totalDuration: 0
    };
  }

  // Media playlist
  const segments = [];
  let totalDuration = 0;
  let currentKey = null;
  let currentMap = null;
  let mediaSequence = 0;
  let targetDuration = 6;
  let isEndList = false;
  let pendingDuration = 0;
  let pendingByteRange = null;
  let isFmp4 = false;
  let lastByteRangeEnd = 0;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (line.startsWith('#EXT-X-MEDIA-SEQUENCE:')) {
      mediaSequence = parseInt(line.split(':')[1], 10) || 0;
    } else if (line.startsWith('#EXT-X-TARGETDURATION:')) {
      targetDuration = parseFloat(line.split(':')[1]) || 6;
    } else if (line.startsWith('#EXT-X-ENDLIST')) {
      isEndList = true;
    } else if (line.startsWith('#EXT-X-KEY:')) {
      const attrs = parseAttributes(line.slice('#EXT-X-KEY:'.length));
      const method = (attrs.METHOD || 'NONE').toUpperCase();
      if (method === 'NONE') {
        currentKey = null;
      } else {
        currentKey = {
          method,
          uri: attrs.URI ? resolveUrl(manifestUrl, attrs.URI) : null,
          iv: attrs.IV || null
        };
      }
    } else if (line.startsWith('#EXT-X-MAP:')) {
      const attrs = parseAttributes(line.slice('#EXT-X-MAP:'.length));
      if (attrs.URI) {
        isFmp4 = true;
        currentMap = {
          uri: resolveUrl(manifestUrl, attrs.URI),
          byteRange: parseByteRange(attrs.BYTERANGE, 0)
        };
      }
    } else if (line.startsWith('#EXTINF:')) {
      const val = line.slice('#EXTINF:'.length).split(',')[0];
      pendingDuration = parseFloat(val) || 0;
    } else if (line.startsWith('#EXT-X-BYTERANGE:')) {
      pendingByteRange = parseByteRange(line.slice('#EXT-X-BYTERANGE:'.length), lastByteRangeEnd);
      if (pendingByteRange) {
        lastByteRangeEnd = pendingByteRange.offset + pendingByteRange.length;
      }
    } else if (!line.startsWith('#')) {
      const seq = mediaSequence + segments.length;
      const segUrl = resolveUrl(manifestUrl, line);
      if (/\.(m4s|mp4|cmfv|cmfa)(\?|$)/i.test(segUrl)) {
        isFmp4 = true;
      }
      segments.push({
        seq,
        url: segUrl,
        duration: pendingDuration,
        byteRange: pendingByteRange,
        key: currentKey ? { ...currentKey } : null,
        map: currentMap ? { ...currentMap } : null
      });
      totalDuration += pendingDuration;
      pendingDuration = 0;
      pendingByteRange = null;
    }
  }

  return {
    kind: 'hls',
    isMaster: false,
    isLive: !isEndList,
    isFmp4,
    hasDrm,
    url: manifestUrl,
    targetDuration,
    mediaSequence,
    totalDuration,
    segments,
    initSegment: currentMap,
    variants: [],
    audioTracks: [],
    subtitles: []
  };
}

function parseByteRange(str, prevEnd) {
  if (!str) return null;
  const parts = str.split('@');
  const length = parseInt(parts[0], 10);
  if (!Number.isFinite(length) || length <= 0) return null;
  const offset = parts[1] !== undefined ? parseInt(parts[1], 10) : prevEnd;
  return { offset: Number.isFinite(offset) ? offset : 0, length };
}

function parseIsoDuration(str) {
  if (!str) return 0;
  const m = /^P(?:(\d+)Y)?(?:(\d+)M)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:([\d.]+)S)?)?$/i.exec(str);
  if (!m) return 0;
  const days = parseFloat(m[3] || 0);
  const hours = parseFloat(m[4] || 0);
  const minutes = parseFloat(m[5] || 0);
  const seconds = parseFloat(m[6] || 0);
  return days * 86400 + hours * 3600 + minutes * 60 + seconds;
}

function replaceDashTemplate(tpl, vars) {
  return String(tpl || '').replace(/\$(RepresentationID|Number|Bandwidth|Time)(?:%0(\d+)d)?\$/g, (_, key, pad) => {
    const val = vars[key] ?? '';
    if (pad) return String(val).padStart(parseInt(pad, 10), '0');
    return String(val);
  }).replace(/\$\$/g, '$');
}

function parseDashXmlFallback(text) {
  // Lightweight regex-based XML parser for Service Worker environments without DOMParser
  const attrsOf = (tag) => {
    const out = {};
    const re = /([\w:-]+)\s*=\s*"([^"]*)"/g;
    let m;
    while ((m = re.exec(tag)) !== null) out[m[1]] = m[2];
    return out;
  };
  const mpdMatch = text.match(/<MPD\b([^>]*)>/i);
  const mpdAttrs = mpdMatch ? attrsOf(mpdMatch[1]) : {};
  return { mpdAttrs, raw: text };
}

export function parseDashManifest(text, manifestUrl) {
  const { hasDrm, drmSystem } = detectDashDrm(text);

  if (typeof DOMParser === 'undefined') {
    // Minimal summary fallback when running inside Service Worker
    const { mpdAttrs } = parseDashXmlFallback(text);
    const totalDuration = parseIsoDuration(mpdAttrs.mediaPresentationDuration);
    const isLive = (mpdAttrs.type || 'static').toLowerCase() === 'dynamic';
    const videoVariants = [];
    const audioTracks = [];

    const adaptRe = /<AdaptationSet\b([^>]*)>([\s\S]*?)<\/AdaptationSet>/gi;
    let am;
    while ((am = adaptRe.exec(text)) !== null) {
      const aAttrs = {};
      am[1].replace(/([\w:-]+)\s*=\s*"([^"]*)"/g, (_, k, v) => (aAttrs[k] = v));
      const aBody = am[2];
      const mime = (aAttrs.mimeType || '').toLowerCase();
      const isAudio = mime.startsWith('audio/') || aAttrs.contentType === 'audio';

      const repRe = /<Representation\b([^>]*)(?:\/>|>([\s\S]*?)<\/Representation>)/gi;
      let rm;
      while ((rm = repRe.exec(aBody)) !== null) {
        const rAttrs = {};
        rm[1].replace(/([\w:-]+)\s*=\s*"([^"]*)"/g, (_, k, v) => (rAttrs[k] = v));
        const rMime = (rAttrs.mimeType || mime || '').toLowerCase();
        const repIsAudio = isAudio || rMime.startsWith('audio/');
        const width = parseInt(rAttrs.width || aAttrs.width || '0', 10) || 0;
        const height = parseInt(rAttrs.height || aAttrs.height || '0', 10) || 0;
        const bandwidth = parseInt(rAttrs.bandwidth || '0', 10) || 0;
        const id = rAttrs.id || `rep-${videoVariants.length + audioTracks.length}`;

        if (repIsAudio) {
          audioTracks.push({
            id,
            type: 'dash',
            name: aAttrs.lang ? `Audio (${aAttrs.lang})` : `Audio ${Math.round(bandwidth / 1000)}k`,
            lang: aAttrs.lang || '',
            bandwidth,
            codecs: rAttrs.codecs || aAttrs.codecs || '',
            mimeType: rMime || 'audio/mp4',
            url: manifestUrl,
            representationId: id
          });
        } else {
          videoVariants.push({
            id,
            type: 'dash',
            url: manifestUrl,
            representationId: id,
            width,
            height,
            resolution: width && height ? `${width}x${height}` : '',
            qualityLabel: getQualityLabel(width, height, bandwidth) || 'Video',
            bandwidth,
            codecs: rAttrs.codecs || aAttrs.codecs || '',
            mimeType: rMime || 'video/mp4'
          });
        }
      }
    }

    videoVariants.sort((a, b) => (b.height - a.height) || (b.bandwidth - a.bandwidth));

    return {
      kind: 'dash',
      isMaster: true,
      isLive,
      hasDrm,
      drmSystem,
      url: manifestUrl,
      totalDuration,
      variants: videoVariants,
      audioTracks,
      subtitles: []
    };
  }

  const parser = new DOMParser();
  const doc = parser.parseFromString(text, 'application/xml');
  if (doc.querySelector('parsererror')) {
    throw new Error('Invalid DASH MPD XML manifest');
  }

  const mpd = doc.querySelector('MPD');
  if (!mpd) throw new Error('Missing <MPD> root element');

  const isLive = (mpd.getAttribute('type') || 'static').toLowerCase() === 'dynamic';
  const totalDuration = parseIsoDuration(mpd.getAttribute('mediaPresentationDuration'));

  const directBaseEl = Array.from(mpd.children).find((el) => el.tagName === 'BaseURL');
  const mpdBaseUrl = directBaseEl ? resolveUrl(manifestUrl, directBaseEl.textContent.trim()) : manifestUrl;

  const variants = [];
  const audioTracks = [];

  const periods = mpd.querySelectorAll('Period');
  periods.forEach((period, periodIdx) => {
    const periodBaseEl = Array.from(period.children).find((el) => el.tagName === 'BaseURL');
    const periodBaseUrl = periodBaseEl ? resolveUrl(mpdBaseUrl, periodBaseEl.textContent.trim()) : mpdBaseUrl;
    const periodDuration = parseIsoDuration(period.getAttribute('duration')) || totalDuration;

    const adaptationSets = period.querySelectorAll('AdaptationSet');
    adaptationSets.forEach((as) => {
      const asBaseEl = Array.from(as.children).find((el) => el.tagName === 'BaseURL');
      const asBaseUrl = asBaseEl ? resolveUrl(periodBaseUrl, asBaseEl.textContent.trim()) : periodBaseUrl;
      const asMime = (as.getAttribute('mimeType') || '').toLowerCase();
      const asContentType = (as.getAttribute('contentType') || '').toLowerCase();
      const asLang = as.getAttribute('lang') || '';
      const asCodecs = as.getAttribute('codecs') || '';
      const asTemplate = Array.from(as.children).find((el) => el.tagName === 'SegmentTemplate');
      const asList = Array.from(as.children).find((el) => el.tagName === 'SegmentList');

      as.querySelectorAll('Representation').forEach((rep) => {
        const repId = rep.getAttribute('id') || `p${periodIdx}-rep-${variants.length + audioTracks.length}`;
        const repBaseEl = Array.from(rep.children).find((el) => el.tagName === 'BaseURL');
        const repBaseUrl = repBaseEl ? resolveUrl(asBaseUrl, repBaseEl.textContent.trim()) : asBaseUrl;
        const mime = (rep.getAttribute('mimeType') || asMime || '').toLowerCase();
        const isAudio = mime.startsWith('audio/') || asContentType === 'audio';
        const isVideo = mime.startsWith('video/') || asContentType === 'video' || (!isAudio && !mime.startsWith('text/'));
        if (!isVideo && !isAudio) return;

        const width = parseInt(rep.getAttribute('width') || as.getAttribute('width') || '0', 10) || 0;
        const height = parseInt(rep.getAttribute('height') || as.getAttribute('height') || '0', 10) || 0;
        const bandwidth = parseInt(rep.getAttribute('bandwidth') || '0', 10) || 0;
        const codecs = rep.getAttribute('codecs') || asCodecs || '';

        const tpl = Array.from(rep.children).find((el) => el.tagName === 'SegmentTemplate') || asTemplate;
        const list = Array.from(rep.children).find((el) => el.tagName === 'SegmentList') || asList;
        const segBase = Array.from(rep.children).find((el) => el.tagName === 'SegmentBase');

        const { initUrl, segments } = buildDashSegments({
          baseUrl: repBaseUrl,
          repId,
          bandwidth,
          periodDuration,
          tpl,
          list,
          segBase
        });

        const item = {
          id: repId,
          type: 'dash',
          url: manifestUrl,
          directUrl: !tpl && !list && repBaseEl ? repBaseUrl : '',
          representationId: repId,
          width,
          height,
          resolution: width && height ? `${width}x${height}` : '',
          qualityLabel: isAudio
            ? (asLang ? `Audio (${asLang})` : `Audio ${Math.round(bandwidth / 1000)}k`)
            : (getQualityLabel(width, height, bandwidth) || 'Video'),
          bandwidth,
          codecs,
          mimeType: mime || (isAudio ? 'audio/mp4' : 'video/mp4'),
          lang: asLang,
          initUrl,
          segments,
          isAudioOnly: isAudio
        };

        if (isAudio) audioTracks.push(item);
        else variants.push(item);
      });
    });
  });

  variants.sort((a, b) => (b.height - a.height) || (b.bandwidth - a.bandwidth));
  audioTracks.sort((a, b) => b.bandwidth - a.bandwidth);

  return {
    kind: 'dash',
    isMaster: true,
    isLive,
    hasDrm,
    drmSystem,
    url: manifestUrl,
    totalDuration,
    variants,
    audioTracks,
    subtitles: []
  };
}

function buildDashSegments({ baseUrl, repId, bandwidth, periodDuration, tpl, list, segBase }) {
  const vars = { RepresentationID: repId, Bandwidth: bandwidth, Number: 0, Time: 0 };
  let initUrl = null;
  const segments = [];

  if (tpl) {
    const initTpl = tpl.getAttribute('initialization');
    const mediaTpl = tpl.getAttribute('media');
    const timescale = parseInt(tpl.getAttribute('timescale') || '1', 10) || 1;
    const startNumber = parseInt(tpl.getAttribute('startNumber') || '1', 10);
    const duration = parseInt(tpl.getAttribute('duration') || '0', 10) || 0;

    if (initTpl) {
      initUrl = resolveUrl(baseUrl, replaceDashTemplate(initTpl, vars));
    }

    const timeline = tpl.querySelector('SegmentTimeline');
    if (timeline && mediaTpl) {
      let currentTime = 0;
      let segNum = startNumber;
      timeline.querySelectorAll('S').forEach((s) => {
        const tAttr = s.getAttribute('t');
        if (tAttr !== null) currentTime = parseInt(tAttr, 10);
        const d = parseInt(s.getAttribute('d') || '0', 10);
        const r = parseInt(s.getAttribute('r') || '0', 10);
        const count = r >= 0 ? r + 1 : 1;
        for (let i = 0; i < count; i++) {
          const url = resolveUrl(
            baseUrl,
            replaceDashTemplate(mediaTpl, {
              RepresentationID: repId,
              Bandwidth: bandwidth,
              Number: segNum,
              Time: currentTime
            })
          );
          segments.push({ seq: segNum, url, duration: d / timescale });
          currentTime += d;
          segNum++;
        }
      });
    } else if (mediaTpl && duration > 0 && periodDuration > 0) {
      const segDurationSec = duration / timescale;
      const count = Math.ceil(periodDuration / segDurationSec);
      for (let i = 0; i < count; i++) {
        const num = startNumber + i;
        const url = resolveUrl(
          baseUrl,
          replaceDashTemplate(mediaTpl, {
            RepresentationID: repId,
            Bandwidth: bandwidth,
            Number: num,
            Time: i * duration
          })
        );
        segments.push({ seq: num, url, duration: segDurationSec });
      }
    }
  } else if (list) {
    const initEl = list.querySelector('Initialization');
    if (initEl && initEl.getAttribute('sourceURL')) {
      initUrl = resolveUrl(baseUrl, initEl.getAttribute('sourceURL'));
    }
    list.querySelectorAll('SegmentURL').forEach((el, i) => {
      const media = el.getAttribute('media');
      if (media) {
        segments.push({ seq: i, url: resolveUrl(baseUrl, media), duration: 0 });
      }
    });
  } else if (segBase || baseUrl) {
    // Single-file BaseURL representation
    segments.push({ seq: 0, url: baseUrl, duration: periodDuration });
  }

  return { initUrl, segments };
}
