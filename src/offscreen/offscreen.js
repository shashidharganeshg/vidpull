import muxjs from 'mux.js';
import { MSG } from '../shared/constants.js';
import { parseDashManifest, parseHlsManifest } from '../shared/manifest-parser.js';

// Active tasks map in offscreen memory
const controllers = new Map();

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms));
}

function concatUint8Arrays(arrays) {
  let total = 0;
  for (const a of arrays) total += a.byteLength;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const a of arrays) {
    out.set(a, offset);
    offset += a.byteLength;
  }
  return out;
}

function isMpegTs(buf) {
  return buf.byteLength >= 188 && buf[0] === 0x47;
}

function readFourCC(dv, offset) {
  return String.fromCharCode(
    dv.getUint8(offset),
    dv.getUint8(offset + 1),
    dv.getUint8(offset + 2),
    dv.getUint8(offset + 3)
  );
}

function walkBoxes(dv, start, end, visitor) {
  let offset = start;
  while (offset + 8 <= end) {
    let size = dv.getUint32(offset, false);
    const type = readFourCC(dv, offset + 4);
    let headerSize = 8;
    if (size === 1) {
      if (offset + 16 > end) break;
      const hi = dv.getUint32(offset + 8, false);
      const lo = dv.getUint32(offset + 12, false);
      size = hi * 0x100000000 + lo;
      headerSize = 16;
    } else if (size === 0) {
      size = end - offset;
    }
    if (size < headerSize || offset + size > end) break;
    visitor(type, offset, offset + headerSize, offset + size);
    offset += size;
  }
}

function readTrackTimescales(initBuf) {
  const dv = new DataView(initBuf.buffer, initBuf.byteOffset, initBuf.byteLength);
  let mvhdTimescale = 90000;
  const trackTimescales = new Map();

  walkBoxes(dv, 0, dv.byteLength, (type, _start, body, end) => {
    if (type !== 'moov') return;
    walkBoxes(dv, body, end, (mType, _ms, mBody, mEnd) => {
      if (mType === 'mvhd') {
        const version = dv.getUint8(mBody);
        const tsOff = version === 1 ? mBody + 20 : mBody + 12;
        if (tsOff + 4 <= mEnd) {
          mvhdTimescale = dv.getUint32(tsOff, false) || 90000;
        }
      } else if (mType === 'trak') {
        let trackId = 0;
        let mdhdTs = 0;
        walkBoxes(dv, mBody, mEnd, (tType, _ts, tBody, tEnd) => {
          if (tType === 'tkhd') {
            const version = dv.getUint8(tBody);
            const idOff = version === 1 ? tBody + 20 : tBody + 12;
            if (idOff + 4 <= tEnd) trackId = dv.getUint32(idOff, false);
          } else if (tType === 'mdia') {
            walkBoxes(dv, tBody, tEnd, (mdType, _mds, mdBody, mdEnd) => {
              if (mdType === 'mdhd') {
                const version = dv.getUint8(mdBody);
                const tsOff = version === 1 ? mdBody + 20 : mdBody + 12;
                if (tsOff + 4 <= mdEnd) mdhdTs = dv.getUint32(tsOff, false);
              }
            });
          }
        });
        if (trackId > 0 && mdhdTs > 0) trackTimescales.set(trackId, mdhdTs);
      }
    });
  });

  return { mvhdTimescale, trackTimescales };
}

function measureTrackDurations(mediaChunks) {
  // Returns Map<trackId, durationInTrackTimescale> measured from moof/traf/(tfhd, tfdt, trun)
  const trackTotals = new Map();
  const trackMaxEnd = new Map();

  for (const chunk of mediaChunks) {
    const dv = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    walkBoxes(dv, 0, dv.byteLength, (type, _s, body, end) => {
      if (type !== 'moof') return;
      walkBoxes(dv, body, end, (mType, _ms, mBody, mEnd) => {
        if (mType !== 'traf') return;
        let trackId = 0;
        let defaultSampleDuration = 0;
        let baseDecodeTime = 0;
        let fragDuration = 0;

        walkBoxes(dv, mBody, mEnd, (tType, _ts, tBody, tEnd) => {
          if (tType === 'tfhd') {
            const flags = (dv.getUint8(tBody + 1) << 16) | (dv.getUint8(tBody + 2) << 8) | dv.getUint8(tBody + 3);
            let p = tBody + 4;
            if (p + 4 <= tEnd) {
              trackId = dv.getUint32(p, false);
              p += 4;
            }
            if (flags & 0x000001) p += 8; // base_data_offset
            if (flags & 0x000002) p += 4; // sample_description_index
            if ((flags & 0x000008) && p + 4 <= tEnd) {
              defaultSampleDuration = dv.getUint32(p, false);
            }
          } else if (tType === 'tfdt') {
            const version = dv.getUint8(tBody);
            if (version === 1 && tBody + 12 <= tEnd) {
              const hi = dv.getUint32(tBody + 4, false);
              const lo = dv.getUint32(tBody + 8, false);
              baseDecodeTime = hi * 0x100000000 + lo;
            } else if (tBody + 8 <= tEnd) {
              baseDecodeTime = dv.getUint32(tBody + 4, false);
            }
          } else if (tType === 'trun') {
            const flags = (dv.getUint8(tBody + 1) << 16) | (dv.getUint8(tBody + 2) << 8) | dv.getUint8(tBody + 3);
            if (tBody + 8 > tEnd) return;
            const sampleCount = dv.getUint32(tBody + 4, false);
            let p = tBody + 8;
            if (flags & 0x000001) p += 4; // data_offset
            if (flags & 0x000004) p += 4; // first_sample_flags
            const hasDur = Boolean(flags & 0x000100);
            const hasSize = Boolean(flags & 0x000200);
            const hasFlags = Boolean(flags & 0x000400);
            const hasCto = Boolean(flags & 0x000800);
            const entrySize = (hasDur ? 4 : 0) + (hasSize ? 4 : 0) + (hasFlags ? 4 : 0) + (hasCto ? 4 : 0);

            if (hasDur) {
              for (let i = 0; i < sampleCount && p + entrySize <= tEnd; i++) {
                fragDuration += dv.getUint32(p, false);
                p += entrySize;
              }
            } else if (defaultSampleDuration > 0) {
              fragDuration += sampleCount * defaultSampleDuration;
            }
          }
        });

        if (trackId > 0 && fragDuration > 0) {
          trackTotals.set(trackId, (trackTotals.get(trackId) || 0) + fragDuration);
          trackMaxEnd.set(trackId, Math.max(trackMaxEnd.get(trackId) || 0, baseDecodeTime + fragDuration));
        }
      });
    });
  }

  return { trackTotals, trackMaxEnd };
}

function writeBoxDuration(dv, boxBody, boxEnd, durationTicks) {
  const version = dv.getUint8(boxBody);
  const clamped = Math.max(0, Math.round(durationTicks));
  if (version === 1) {
    const off = boxBody + 24;
    if (off + 8 <= boxEnd) {
      dv.setUint32(off, Math.floor(clamped / 0x100000000), false);
      dv.setUint32(off + 4, clamped >>> 0, false);
    }
  } else {
    const off = boxBody + 16;
    if (off + 4 <= boxEnd) {
      dv.setUint32(off, Math.min(0xfffffffe, clamped) >>> 0, false);
    }
  }
}

function writeTkhdDuration(dv, boxBody, boxEnd, durationTicks) {
  const version = dv.getUint8(boxBody);
  const clamped = Math.max(0, Math.round(durationTicks));
  if (version === 1) {
    const off = boxBody + 28;
    if (off + 8 <= boxEnd) {
      dv.setUint32(off, Math.floor(clamped / 0x100000000), false);
      dv.setUint32(off + 4, clamped >>> 0, false);
    }
  } else {
    const off = boxBody + 20;
    if (off + 4 <= boxEnd) {
      dv.setUint32(off, Math.min(0xfffffffe, clamped) >>> 0, false);
    }
  }
}

// Fixes mux.js's hardcoded mvhd/tkhd/mdhd duration of 0xFFFFFFFF (which displays as 13:15:21 at 90kHz!)
function patchMp4Durations(initSegment, mediaChunks, fallbackDurationSec = 0) {
  const patched = new Uint8Array(initSegment);
  const { mvhdTimescale, trackTimescales } = readTrackTimescales(patched);
  const { trackTotals } = measureTrackDurations(mediaChunks);

  // Compute real total duration in seconds from measured media samples (prefer video/longest track)
  let maxDurationSec = 0;
  for (const [trackId, ticks] of trackTotals.entries()) {
    const ts = trackTimescales.get(trackId) || mvhdTimescale;
    const sec = ticks / ts;
    if (sec > maxDurationSec && Number.isFinite(sec)) {
      maxDurationSec = sec;
    }
  }
  if (maxDurationSec <= 0 && fallbackDurationSec > 0 && Number.isFinite(fallbackDurationSec)) {
    maxDurationSec = fallbackDurationSec;
  }
  if (maxDurationSec <= 0) return patched;

  const dv = new DataView(patched.buffer, patched.byteOffset, patched.byteLength);
  const mvhdDurationTicks = Math.round(maxDurationSec * mvhdTimescale);

  walkBoxes(dv, 0, dv.byteLength, (type, _s, body, end) => {
    if (type !== 'moov') return;
    walkBoxes(dv, body, end, (mType, _ms, mBody, mEnd) => {
      if (mType === 'mvhd') {
        writeBoxDuration(dv, mBody, mEnd, mvhdDurationTicks);
      } else if (mType === 'trak') {
        let trackId = 0;
        let tkhdRef = null;
        let mdhdRef = null;
        let mdhdTs = mvhdTimescale;

        walkBoxes(dv, mBody, mEnd, (tType, _ts, tBody, tEnd) => {
          if (tType === 'tkhd') {
            tkhdRef = { body: tBody, end: tEnd };
            const version = dv.getUint8(tBody);
            const idOff = version === 1 ? tBody + 20 : tBody + 12;
            if (idOff + 4 <= tEnd) trackId = dv.getUint32(idOff, false);
          } else if (tType === 'mdia') {
            walkBoxes(dv, tBody, tEnd, (mdType, _mds, mdBody, mdEnd) => {
              if (mdType === 'mdhd') {
                mdhdRef = { body: mdBody, end: mdEnd };
                const version = dv.getUint8(mdBody);
                const tsOff = version === 1 ? mdBody + 20 : mdBody + 12;
                if (tsOff + 4 <= mdEnd) mdhdTs = dv.getUint32(tsOff, false) || mvhdTimescale;
              }
            });
          }
        });

        const measuredTicks = trackTotals.get(trackId) || 0;
        const trackSec = measuredTicks > 0 ? measuredTicks / mdhdTs : maxDurationSec;
        if (tkhdRef) {
          // Per ISO 14496-12, tkhd.duration is always in mvhd timescale
          writeTkhdDuration(dv, tkhdRef.body, tkhdRef.end, Math.round(trackSec * mvhdTimescale));
        }
        if (mdhdRef) {
          // Per ISO 14496-12, mdhd.duration is in the track's own mdhd timescale
          const mdhdTicks = measuredTicks > 0 ? measuredTicks : Math.round(trackSec * mdhdTs);
          writeBoxDuration(dv, mdhdRef.body, mdhdRef.end, mdhdTicks);
        }
      }
    });
  });

  return patched;
}

// Ensures strictly monotonic mfhd.sequence_number (1, 2, 3, ...) across all moof boxes
// (mux.js maintains separate 0-based counters for audio and video streams).
function normalizeMoofSequences(mediaChunks) {
  let seq = 1;
  for (const chunk of mediaChunks) {
    const dv = new DataView(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    walkBoxes(dv, 0, dv.byteLength, (type, _s, body, end) => {
      if (type !== 'moof') return;
      walkBoxes(dv, body, end, (mType, _ms, mBody, mEnd) => {
        if (mType === 'mfhd' && mBody + 8 <= mEnd) {
          dv.setUint32(mBody + 4, seq++, false);
        }
      });
    });
  }
}

function transmuxTsToMp4(tsSegments, fallbackDurationSec = 0) {
  return new Promise((resolve, reject) => {
    try {
      const transmuxer = new muxjs.mp4.Transmuxer({
        keepOriginalTimestamps: false,
        remux: true
      });
      const chunks = [];
      let initSegment = null;

      transmuxer.on('data', (segment) => {
        if (!initSegment && segment.initSegment && segment.initSegment.byteLength) {
          initSegment = new Uint8Array(segment.initSegment);
        }
        if (segment.data && segment.data.byteLength) {
          chunks.push(new Uint8Array(segment.data));
        }
      });

      // Flush PER SEGMENT so audio & video are properly interleaved (~2-6s pairs)
      // instead of dumping ALL audio at byte 0 and ALL video at the end of the file!
      for (let i = 0; i < tsSegments.length; i++) {
        const seg = tsSegments[i];
        if (!seg || !seg.byteLength) continue;
        transmuxer.push(seg);
        transmuxer.flush();
      }

      if (!initSegment && !chunks.length) {
        reject(new Error('Transmuxer produced no MP4 output'));
        return;
      }
      normalizeMoofSequences(chunks);
      const fixedInit = initSegment ? patchMp4Durations(initSegment, chunks, fallbackDurationSec) : null;
      const parts = fixedInit ? [fixedInit, ...chunks] : chunks;
      resolve(concatUint8Arrays(parts));
    } catch (err) {
      reject(err);
    }
  });
}

function parseIv(ivStr, seq) {
  const iv = new Uint8Array(16);
  if (ivStr) {
    const clean = ivStr.replace(/^0x/i, '').padStart(32, '0');
    for (let i = 0; i < 16; i++) {
      iv[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16) || 0;
    }
    return iv;
  }
  const view = new DataView(iv.buffer);
  view.setUint32(12, seq >>> 0, false);
  return iv;
}

async function fetchAesKey(keyCache, uri, signal) {
  if (keyCache.has(uri)) return keyCache.get(uri);
  const res = await fetch(uri, { signal, credentials: 'include' });
  if (!res.ok) throw new Error(`Failed to fetch AES-128 key (${res.status})`);
  const raw = await res.arrayBuffer();
  const cryptoKey = await crypto.subtle.importKey('raw', raw, { name: 'AES-CBC' }, false, ['decrypt']);
  keyCache.set(uri, cryptoKey);
  return cryptoKey;
}

async function fetchBufferWithRetry(url, opts = {}, retries = 3, signal) {
  let lastErr = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    if (signal?.aborted) throw new DOMException('Aborted', 'AbortError');
    try {
      const headers = {};
      if (opts.byteRange) {
        const end = opts.byteRange.offset + opts.byteRange.length - 1;
        headers['Range'] = `bytes=${opts.byteRange.offset}-${end}`;
      }
      const res = await fetch(url, {
        headers,
        signal,
        credentials: 'omit'
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      return new Uint8Array(await res.arrayBuffer());
    } catch (err) {
      if (err.name === 'AbortError') throw err;
      lastErr = err;
      if (attempt < retries) {
        await sleep(300 * Math.pow(2, attempt));
      }
    }
  }
  throw lastErr || new Error('Fetch failed');
}

function sendUpdate(taskId, patch) {
  chrome.runtime.sendMessage({
    type: MSG.OFFSCREEN_TASK_UPDATE,
    taskId,
    patch
  }).catch(() => {});
}

function sendComplete(taskId, payload) {
  chrome.runtime.sendMessage({
    type: MSG.OFFSCREEN_TASK_COMPLETE,
    taskId,
    payload
  }).catch(() => {});
}

function sendError(taskId, error) {
  chrome.runtime.sendMessage({
    type: MSG.OFFSCREEN_TASK_ERROR,
    taskId,
    error: String(error?.message || error || 'Download failed')
  }).catch(() => {});
}

async function waitIfPaused(ctrl) {
  while (ctrl.paused && !ctrl.abortController.signal.aborted) {
    await sleep(150);
  }
  if (ctrl.abortController.signal.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }
}

async function runPool(items, concurrency, worker, ctrl) {
  let nextIdx = 0;
  const results = new Array(items.length);
  const runners = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (true) {
      await waitIfPaused(ctrl);
      const idx = nextIdx++;
      if (idx >= items.length) break;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

function createBlobDownload(bytes, mimeType) {
  const blob = new Blob([bytes], { type: mimeType });
  const blobUrl = URL.createObjectURL(blob);
  // Keep alive long enough for chrome.downloads to finish copying it
  setTimeout(() => URL.revokeObjectURL(blobUrl), 5 * 60_000);
  return { blobUrl, size: blob.size };
}

async function handleHlsDownload(task, ctrl) {
  const { id: taskId, url, outputFormat = 'mp4', concurrency = 6 } = task;
  const signal = ctrl.abortController.signal;

  sendUpdate(taskId, { status: 'downloading', phase: 'Parsing HLS manifest…', progress: 0 });

  const manifestRes = await fetch(url, { signal });
  if (!manifestRes.ok) throw new Error(`Manifest fetch failed (${manifestRes.status})`);
  let manifestText = await manifestRes.text();
  let parsed = parseHlsManifest(manifestText, url);

  if (parsed.hasDrm) {
    throw new Error('This stream uses DRM encryption and cannot be downloaded.');
  }

  // If user handed us a master playlist directly, select highest quality variant automatically
  let mediaUrl = url;
  if (parsed.isMaster) {
    if (!parsed.variants.length) throw new Error('No playable variants in HLS master playlist');
    mediaUrl = parsed.variants[0].url;
    const varRes = await fetch(mediaUrl, { signal });
    if (!varRes.ok) throw new Error(`Variant manifest fetch failed (${varRes.status})`);
    manifestText = await varRes.text();
    parsed = parseHlsManifest(manifestText, mediaUrl);
    if (parsed.hasDrm) throw new Error('This stream uses DRM encryption and cannot be downloaded.');
  }

  const segments = parsed.segments;
  if (!segments.length) throw new Error('No segments found in HLS playlist');

  const keyCache = new Map();
  let downloadedBytes = 0;
  let completedSegs = 0;
  const startTs = Date.now();

  let initData = null;
  if (parsed.initSegment) {
    initData = await fetchBufferWithRetry(
      parsed.initSegment.uri,
      { byteRange: parsed.initSegment.byteRange },
      3,
      signal
    );
    downloadedBytes += initData.byteLength;
  }

  sendUpdate(taskId, {
    phase: `Downloading ${segments.length} segments (${concurrency}x parallel)…`,
    totalSegments: segments.length,
    completedSegments: 0
  });

  const segmentBuffers = await runPool(
    segments,
    concurrency,
    async (seg) => {
      let data = await fetchBufferWithRetry(seg.url, { byteRange: seg.byteRange }, 3, signal);
      if (seg.key && seg.key.method === 'AES-128' && seg.key.uri) {
        const key = await fetchAesKey(keyCache, seg.key.uri, signal);
        const iv = parseIv(seg.key.iv, seg.seq);
        const decrypted = await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, data);
        data = new Uint8Array(decrypted);
      }
      downloadedBytes += data.byteLength;
      completedSegs++;
      const elapsed = Math.max(0.25, (Date.now() - startTs) / 1000);
      const speed = downloadedBytes / elapsed;
      const pct = Math.min(92, Math.round((completedSegs / segments.length) * 92));
      const eta = completedSegs > 0 ? ((segments.length - completedSegs) * (elapsed / completedSegs)) : 0;

      sendUpdate(taskId, {
        progress: pct,
        downloadedBytes,
        speed,
        eta,
        completedSegments: completedSegs,
        totalSegments: segments.length,
        phase: `Segment ${completedSegs}/${segments.length}`
      });
      return data;
    },
    ctrl
  );

  await waitIfPaused(ctrl);
  sendUpdate(taskId, { progress: 94, phase: 'Remuxing into playable file…' });

  let finalBytes;
  let ext;
  let mimeType;

  const isFmp4 = parsed.isFmp4 || (initData && initData.byteLength > 0);
  const looksTs = segmentBuffers.length > 0 && isMpegTs(segmentBuffers[0]);

  if (isFmp4) {
    finalBytes = initData ? concatUint8Arrays([initData, ...segmentBuffers]) : concatUint8Arrays(segmentBuffers);
    ext = 'mp4';
    mimeType = 'video/mp4';
  } else if (looksTs && outputFormat === 'mp4') {
    try {
      finalBytes = await transmuxTsToMp4(segmentBuffers, parsed.totalDuration || 0);
      ext = 'mp4';
      mimeType = 'video/mp4';
    } catch (muxErr) {
      console.warn('mux.js transmux fallback to .ts:', muxErr);
      finalBytes = concatUint8Arrays(segmentBuffers);
      ext = 'ts';
      mimeType = 'video/mp2t';
    }
  } else {
    finalBytes = concatUint8Arrays(segmentBuffers);
    ext = looksTs ? 'ts' : 'mp4';
    mimeType = looksTs ? 'video/mp2t' : 'video/mp4';
  }

  const { blobUrl, size } = createBlobDownload(finalBytes, mimeType);
  sendComplete(taskId, {
    blobUrl,
    size,
    ext,
    mimeType,
    filenameBase: task.filenameBase
  });
}

async function handleDashDownload(task, ctrl) {
  const { id: taskId, url, representationId, concurrency = 6 } = task;
  const signal = ctrl.abortController.signal;

  sendUpdate(taskId, { status: 'downloading', phase: 'Parsing DASH MPD…', progress: 0 });
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`DASH manifest fetch failed (${res.status})`);
  const text = await res.text();
  const parsed = parseDashManifest(text, url);

  if (parsed.hasDrm) {
    throw new Error('This DASH stream uses DRM ContentProtection and cannot be downloaded.');
  }

  const allReps = [...parsed.variants, ...parsed.audioTracks];
  let rep = allReps.find((r) => r.id === representationId) || parsed.variants[0] || parsed.audioTracks[0];
  if (!rep) throw new Error('No downloadable DASH representations found');

  const parts = [];
  let downloadedBytes = 0;
  let completedSegs = 0;
  const startTs = Date.now();

  if (rep.initUrl) {
    const initBuf = await fetchBufferWithRetry(rep.initUrl, {}, 3, signal);
    parts.push(initBuf);
    downloadedBytes += initBuf.byteLength;
  }

  const segs = rep.segments || [];
  if (!segs.length) throw new Error('No DASH segments found for selected track');

  sendUpdate(taskId, {
    phase: `Downloading ${segs.length} DASH segments…`,
    totalSegments: segs.length,
    completedSegments: 0
  });

  const segBuffers = await runPool(
    segs,
    concurrency,
    async (seg) => {
      const buf = await fetchBufferWithRetry(seg.url, {}, 3, signal);
      downloadedBytes += buf.byteLength;
      completedSegs++;
      const elapsed = Math.max(0.25, (Date.now() - startTs) / 1000);
      const speed = downloadedBytes / elapsed;
      const pct = Math.min(95, Math.round((completedSegs / segs.length) * 95));
      const eta = ((segs.length - completedSegs) * (elapsed / completedSegs));
      sendUpdate(taskId, {
        progress: pct,
        downloadedBytes,
        speed,
        eta,
        completedSegments: completedSegs,
        totalSegments: segs.length,
        phase: `Segment ${completedSegs}/${segs.length}`
      });
      return buf;
    },
    ctrl
  );

  sendUpdate(taskId, { progress: 97, phase: 'Assembling fMP4 container…' });
  const finalBytes = concatUint8Arrays([...parts, ...segBuffers]);
  const isAudio = rep.isAudioOnly || (rep.mimeType || '').startsWith('audio/');
  const ext = isAudio ? 'm4a' : 'mp4';
  const mimeType = isAudio ? 'audio/mp4' : 'video/mp4';
  const { blobUrl, size } = createBlobDownload(finalBytes, mimeType);

  sendComplete(taskId, {
    blobUrl,
    size,
    ext,
    mimeType,
    filenameBase: task.filenameBase
  });
}

async function handleParallelDirectDownload(task, ctrl) {
  const { id: taskId, url, totalSize, concurrency = 4 } = task;
  const signal = ctrl.abortController.signal;

  sendUpdate(taskId, { status: 'downloading', phase: 'Preparing parallel chunks…', progress: 0 });

  let size = totalSize || 0;
  let supportsRanges = false;
  let contentType = 'video/mp4';

  try {
    const head = await fetch(url, { method: 'HEAD', signal });
    if (head.ok) {
      size = parseInt(head.headers.get('content-length') || '0', 10) || size;
      supportsRanges = (head.headers.get('accept-ranges') || '').toLowerCase().includes('bytes');
      contentType = (head.headers.get('content-type') || contentType).split(';')[0].trim();
    }
  } catch {
    // Fallback to single fetch
  }

  if (!supportsRanges || size < 1024 * 1024) {
    // Stream single request with progress
    const res = await fetch(url, { signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    contentType = (res.headers.get('content-type') || contentType).split(';')[0].trim();
    const expected = parseInt(res.headers.get('content-length') || '0', 10) || size;
    const reader = res.body.getReader();
    const chunks = [];
    let downloadedBytes = 0;
    const startTs = Date.now();
    while (true) {
      await waitIfPaused(ctrl);
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      downloadedBytes += value.byteLength;
      const elapsed = Math.max(0.25, (Date.now() - startTs) / 1000);
      const speed = downloadedBytes / elapsed;
      const progress = expected > 0 ? Math.min(99, Math.round((downloadedBytes / expected) * 100)) : 50;
      const eta = expected > 0 ? (expected - downloadedBytes) / Math.max(1, speed) : 0;
      sendUpdate(taskId, { progress, downloadedBytes, totalBytes: expected, speed, eta, phase: 'Downloading…' });
    }
    const finalBytes = concatUint8Arrays(chunks);
    const { blobUrl, size: finalSize } = createBlobDownload(finalBytes, contentType);
    sendComplete(taskId, {
      blobUrl,
      size: finalSize,
      ext: task.ext || 'mp4',
      mimeType: contentType,
      filenameBase: task.filenameBase
    });
    return;
  }

  // Parallel Range chunks
  const chunkCount = Math.min(Math.max(2, concurrency), 8, Math.ceil(size / (1024 * 1024)));
  const chunkSize = Math.ceil(size / chunkCount);
  const ranges = [];
  for (let i = 0; i < chunkCount; i++) {
    const start = i * chunkSize;
    const end = Math.min(size - 1, start + chunkSize - 1);
    if (start <= end) ranges.push({ start, length: end - start + 1 });
  }

  let downloadedBytes = 0;
  const startTs = Date.now();

  sendUpdate(taskId, { totalBytes: size, phase: `Parallel download (${ranges.length} threads)…` });

  const buffers = await runPool(
    ranges,
    ranges.length,
    async (r) => {
      const buf = await fetchBufferWithRetry(url, { byteRange: { offset: r.start, length: r.length } }, 3, signal);
      downloadedBytes += buf.byteLength;
      const elapsed = Math.max(0.25, (Date.now() - startTs) / 1000);
      const speed = downloadedBytes / elapsed;
      const progress = Math.min(99, Math.round((downloadedBytes / size) * 100));
      const eta = (size - downloadedBytes) / Math.max(1, speed);
      sendUpdate(taskId, { progress, downloadedBytes, totalBytes: size, speed, eta, phase: `Parallel (${ranges.length} threads)` });
      return buf;
    },
    ctrl
  );

  const finalBytes = concatUint8Arrays(buffers);
  const { blobUrl, size: finalSize } = createBlobDownload(finalBytes, contentType);
  sendComplete(taskId, {
    blobUrl,
    size: finalSize,
    ext: task.ext || 'mp4',
    mimeType: contentType,
    filenameBase: task.filenameBase
  });
}

async function handleLiveHlsRecord(task, ctrl) {
  const { id: taskId, url, outputFormat = 'mp4' } = task;
  const signal = ctrl.abortController.signal;

  const seenUrls = new Set();
  const captured = [];
  const keyCache = new Map();
  let initData = null;
  let downloadedBytes = 0;
  let targetUrl = url;
  const startTs = Date.now();

  // Resolve master playlist if needed
  const firstRes = await fetch(url, { signal });
  if (!firstRes.ok) throw new Error(`Live playlist fetch failed (${firstRes.status})`);
  const firstText = await firstRes.text();
  const firstParsed = parseHlsManifest(firstText, url);
  if (firstParsed.hasDrm) throw new Error('Cannot record DRM-encrypted live stream.');
  if (firstParsed.isMaster && firstParsed.variants.length) {
    targetUrl = firstParsed.variants[0].url;
  }

  sendUpdate(taskId, { status: 'recording', phase: 'Recording live stream…', progress: 0 });

  let pollDelay = 2000;
  while (!ctrl.stopRequested && !signal.aborted) {
    try {
      const res = await fetch(targetUrl, { signal, cache: 'no-store' });
      if (res.ok) {
        const text = await res.text();
        const parsed = parseHlsManifest(text, targetUrl);
        pollDelay = Math.max(1000, Math.min(4000, (parsed.targetDuration || 4) * 500));

        if (!initData && parsed.initSegment) {
          initData = await fetchBufferWithRetry(
            parsed.initSegment.uri,
            { byteRange: parsed.initSegment.byteRange },
            2,
            signal
          );
          downloadedBytes += initData.byteLength;
        }

        for (const seg of parsed.segments) {
          if (ctrl.stopRequested || signal.aborted) break;
          if (seenUrls.has(seg.url)) continue;
          seenUrls.add(seg.url);
          try {
            let data = await fetchBufferWithRetry(seg.url, { byteRange: seg.byteRange }, 2, signal);
            if (seg.key && seg.key.method === 'AES-128' && seg.key.uri) {
              const key = await fetchAesKey(keyCache, seg.key.uri, signal);
              const iv = parseIv(seg.key.iv, seg.seq);
              data = new Uint8Array(await crypto.subtle.decrypt({ name: 'AES-CBC', iv }, key, data));
            }
            captured.push(data);
            downloadedBytes += data.byteLength;
            const elapsed = Math.round((Date.now() - startTs) / 1000);
            sendUpdate(taskId, {
              status: 'recording',
              downloadedBytes,
              completedSegments: captured.length,
              elapsed,
              phase: `Recording • ${captured.length} segments`
            });
          } catch (segErr) {
            if (segErr.name === 'AbortError') break;
            console.warn('Live segment skipped:', segErr);
          }
        }

        // If stream ended naturally, stop recording
        if (!parsed.isLive && captured.length > 0) {
          break;
        }
      }
    } catch (pollErr) {
      if (pollErr.name === 'AbortError') break;
      console.warn('Live poll retry:', pollErr);
    }

    if (ctrl.stopRequested || signal.aborted) break;
    await sleep(pollDelay);
  }

  if (signal.aborted && !ctrl.stopRequested) {
    throw new DOMException('Recording cancelled', 'AbortError');
  }

  if (!captured.length) {
    throw new Error('No segments were captured during live recording.');
  }

  sendUpdate(taskId, { status: 'downloading', progress: 95, phase: 'Finalizing recording…' });

  let finalBytes;
  let ext;
  let mimeType;
  const looksTs = isMpegTs(captured[0]);

  if (initData) {
    finalBytes = concatUint8Arrays([initData, ...captured]);
    ext = 'mp4';
    mimeType = 'video/mp4';
  } else if (looksTs && outputFormat === 'mp4') {
    try {
      finalBytes = await transmuxTsToMp4(captured, 0);
      ext = 'mp4';
      mimeType = 'video/mp4';
    } catch {
      finalBytes = concatUint8Arrays(captured);
      ext = 'ts';
      mimeType = 'video/mp2t';
    }
  } else {
    finalBytes = concatUint8Arrays(captured);
    ext = looksTs ? 'ts' : 'mp4';
    mimeType = looksTs ? 'video/mp2t' : 'video/mp4';
  }

  const { blobUrl, size } = createBlobDownload(finalBytes, mimeType);
  sendComplete(taskId, {
    blobUrl,
    size,
    ext,
    mimeType,
    filenameBase: task.filenameBase || 'live_recording'
  });
}

async function handleInspectUrl(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  if (text.trimStart().startsWith('#EXTM3U') || /\.m3u8(\?|$)/i.test(url)) {
    return parseHlsManifest(text, url);
  }
  if (text.includes('<MPD') || /\.mpd(\?|$)/i.test(url)) {
    return parseDashManifest(text, url);
  }
  throw new Error('URL is not an HLS (.m3u8) or DASH (.mpd) manifest');
}

chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
  if (!msg || !msg.type) return;

  if (msg.type === MSG.OFFSCREEN_INSPECT_URL) {
    handleInspectUrl(msg.url)
      .then((data) => sendResponse({ ok: true, data }))
      .catch((err) => sendResponse({ ok: false, error: err?.message || String(err) }));
    return true;
  }

  if (msg.type === MSG.OFFSCREEN_START_DOWNLOAD) {
    const task = msg.task;
    const ctrl = { abortController: new AbortController(), paused: false, stopRequested: false };
    controllers.set(task.id, ctrl);
    sendResponse({ ok: true });

    const runner =
      task.kind === 'hls'
        ? handleHlsDownload(task, ctrl)
        : task.kind === 'dash'
          ? handleDashDownload(task, ctrl)
          : handleParallelDirectDownload(task, ctrl);

    runner
      .catch((err) => {
        if (err.name === 'AbortError') {
          sendUpdate(task.id, { status: 'cancelled', phase: 'Cancelled' });
        } else {
          sendError(task.id, err);
        }
      })
      .finally(() => {
        controllers.delete(task.id);
      });
    return true;
  }

  if (msg.type === MSG.OFFSCREEN_START_LIVE_RECORD) {
    const task = msg.task;
    const ctrl = { abortController: new AbortController(), paused: false, stopRequested: false };
    controllers.set(task.id, ctrl);
    sendResponse({ ok: true });

    handleLiveHlsRecord(task, ctrl)
      .catch((err) => {
        if (err.name === 'AbortError') {
          sendUpdate(task.id, { status: 'cancelled', phase: 'Cancelled' });
        } else {
          sendError(task.id, err);
        }
      })
      .finally(() => {
        controllers.delete(task.id);
      });
    return true;
  }

  if (msg.type === MSG.OFFSCREEN_STOP_LIVE_RECORD) {
    const ctrl = controllers.get(msg.taskId);
    if (ctrl) {
      ctrl.stopRequested = true;
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false, error: 'Recording not found' });
    }
    return true;
  }

  if (msg.type === MSG.OFFSCREEN_PAUSE_TASK) {
    const ctrl = controllers.get(msg.taskId);
    if (ctrl) {
      ctrl.paused = true;
      sendUpdate(msg.taskId, { status: 'paused', phase: 'Paused' });
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false });
    }
    return true;
  }

  if (msg.type === MSG.OFFSCREEN_RESUME_TASK) {
    const ctrl = controllers.get(msg.taskId);
    if (ctrl) {
      ctrl.paused = false;
      sendUpdate(msg.taskId, { status: 'downloading', phase: 'Resuming…' });
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false });
    }
    return true;
  }

  if (msg.type === MSG.OFFSCREEN_CANCEL_TASK) {
    const ctrl = controllers.get(msg.taskId);
    if (ctrl) {
      ctrl.abortController.abort();
      controllers.delete(msg.taskId);
      sendResponse({ ok: true });
    } else {
      sendResponse({ ok: false });
    }
    return true;
  }
});
