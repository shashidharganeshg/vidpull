import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';

const PORT = parseInt(process.env.TEST_PORT || '8765', 10);
const MEDIA_DIR = path.resolve(process.cwd(), 'tests/fixtures');
fs.mkdirSync(MEDIA_DIR, { recursive: true });

// Generate a clean 3-second 440Hz stereo WAV audio file
function ensureWavFixture() {
  const wavPath = path.join(MEDIA_DIR, 'sample-audio.wav');
  if (fs.existsSync(wavPath)) return;
  const sampleRate = 22050;
  const seconds = 3;
  const numSamples = sampleRate * seconds;
  const channels = 1;
  const bitsPerSample = 16;
  const dataSize = numSamples * channels * (bitsPerSample / 8);
  const buf = Buffer.alloc(44 + dataSize);

  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); // PCM
  buf.writeUInt16LE(channels, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * channels * (bitsPerSample / 8), 28);
  buf.writeUInt16LE(channels * (bitsPerSample / 8), 32);
  buf.writeUInt16LE(bitsPerSample, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const freq = t < 1 ? 440 : t < 2 ? 554.37 : 659.25;
    const sample = Math.sin(2 * Math.PI * freq * t) * 0.35;
    buf.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
  }
  fs.writeFileSync(wavPath, buf);
}

// Generate deterministic AES-128 key + encrypted dummy TS/fMP4 payload for encryption pipeline testing
const AES_KEY = crypto.randomBytes(16);
const AES_IV = crypto.alloc ? Buffer.alloc(16, 0) : Buffer.alloc(16);
AES_IV.writeUInt32BE(0, 12);

// Minimal valid SVG poster data URI
const POSTER_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360">
  <defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#4f46e5"/><stop offset="100%" stop-color="#0ea5e9"/></linearGradient></defs>
  <rect width="640" height="360" fill="url(#g)"/>
  <circle cx="320" cy="180" r="46" fill="rgba(255,255,255,0.22)"/>
  <polygon points="306,158 306,202 346,180" fill="#fff"/>
  <text x="320" y="268" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="22" font-weight="bold">VidPull Test Stream</text>
</svg>`;

// Create minimal valid MPEG-TS packet (188 bytes with 0x47 sync byte + PAT/PMT/null payload)
function makeMpegTsSegment(packetCount = 120) {
  const buf = Buffer.alloc(packetCount * 188);
  for (let i = 0; i < packetCount; i++) {
    const off = i * 188;
    buf[off] = 0x47; // Sync byte
    buf[off + 1] = 0x1f;
    buf[off + 2] = 0xff; // Null PID 0x1FFF
    buf[off + 3] = 0x10 | (i & 0x0f);
    buf.fill(i & 0xff, off + 4, off + 188);
  }
  return buf;
}

ensureWavFixture();

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.wav': 'audio/wav',
  '.mp3': 'audio/mpeg',
  '.m3u8': 'application/vnd.apple.mpegurl',
  '.mpd': 'application/dash+xml',
  '.ts': 'video/mp2t',
  '.m4s': 'video/iso.segment',
  '.svg': 'image/svg+xml'
};

function sendWithRange(req, res, filePath, contentType) {
  const stat = fs.statSync(filePath);
  const total = stat.size;
  res.setHeader('Accept-Ranges', 'bytes');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Content-Type', contentType);

  const range = req.headers.range;
  if (range) {
    const m = /bytes=(\d+)-(\d*)/.exec(range);
    if (m) {
      const start = parseInt(m[1], 10);
      const end = m[2] ? Math.min(total - 1, parseInt(m[2], 10)) : total - 1;
      res.writeHead(206, {
        'Content-Range': `bytes ${start}-${end}/${total}`,
        'Content-Length': end - start + 1
      });
      fs.createReadStream(filePath, { start, end }).pipe(res);
      return;
    }
  }
  res.writeHead(200, { 'Content-Length': total });
  fs.createReadStream(filePath).pipe(res);
}

let liveSeq = 1;
const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Range, Content-Type');
  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  const reqUrl = new URL(req.url, `http://127.0.0.1:${PORT}`);
  const p = reqUrl.pathname;

  if (p === '/' || p === '/index.html') {
    const videoFile = fs.existsSync(path.join(MEDIA_DIR, 'sample-video.mp4'))
      ? '/media/sample-video.mp4'
      : fs.existsSync(path.join(MEDIA_DIR, 'sample-video.webm'))
        ? '/media/sample-video.webm'
        : '/media/sample-video.mp4';
    res.writeHead(200, { 'Content-Type': MIME['.html'] });
    res.end(`<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>VidPull Verification Test Page</title>
  <meta property="og:title" content="Big Buck Demo Stream">
  <meta property="og:image" content="http://127.0.0.1:${PORT}/poster.svg">
  <style>
    body { font-family: system-ui, sans-serif; max-width: 900px; margin: 32px auto; padding: 0 20px; background: #0f172a; color: #f8fafc; }
    .card { background: #1e293b; border: 1px solid #334155; border-radius: 12px; padding: 18px; margin-bottom: 18px; }
    video { width: 100%; max-height: 360px; background: #000; border-radius: 8px; }
    audio { width: 100%; margin-top: 8px; }
    a { color: #38bdf8; }
    code { background: #0f172a; padding: 2px 6px; border-radius: 4px; }
  </style>
</head>
<body>
  <h1>VidPull Local Media Test Bench</h1>
  <div class="card">
    <h2>1. Direct HTML5 Video (${videoFile})</h2>
    <video id="demoVideo" controls muted loop autoplay poster="/poster.svg" title="Animated Canvas Demo">
      <source src="${videoFile}" type="${videoFile.endsWith('.mp4') ? 'video/mp4' : 'video/webm'}">
    </video>
  </div>
  <div class="card">
    <h2>2. Direct Audio (WAV)</h2>
    <audio id="demoAudio" controls src="/media/sample-audio.wav" title="Synthesized Chord Tone"></audio>
  </div>
  <div class="card">
    <h2>3. Adaptive Streams (HLS VOD, HLS Live, DASH, DRM)</h2>
    <ul>
      <li>HLS Master VOD: <a href="/hls/master.m3u8">/hls/master.m3u8</a></li>
      <li>HLS AES-128 Encrypted: <a href="/hls/encrypted.m3u8">/hls/encrypted.m3u8</a></li>
      <li>HLS Live Stream: <a href="/hls/live.m3u8">/hls/live.m3u8</a></li>
      <li>DASH MPD Manifest: <a href="/dash/stream.mpd">/dash/stream.mpd</a></li>
      <li>DRM-Protected HLS (should show DRM badge): <a href="/hls/drm.m3u8">/hls/drm.m3u8</a></li>
    </ul>
  </div>
  <script>
    // Trigger network requests for HLS/DASH manifests so webRequest sniffer captures them automatically
    Promise.all([
      fetch('/hls/master.m3u8').catch(() => {}),
      fetch('/hls/live.m3u8').catch(() => {}),
      fetch('/dash/stream.mpd').catch(() => {}),
      fetch('/hls/drm.m3u8').catch(() => {})
    ]);
  </script>
</body>
</html>`);
    return;
  }

  if (p === '/poster.svg') {
    res.writeHead(200, { 'Content-Type': MIME['.svg'] });
    res.end(POSTER_SVG);
    return;
  }

  if (p.startsWith('/media/')) {
    const file = path.basename(p);
    const full = path.join(MEDIA_DIR, file);
    if (fs.existsSync(full)) {
      const ext = path.extname(file).toLowerCase();
      sendWithRange(req, res, full, MIME[ext] || 'application/octet-stream');
      return;
    }
    res.writeHead(404);
    res.end('Not found');
    return;
  }

  // HLS Master Playlist (3 resolution variants + audio track)
  if (p === '/hls/master.m3u8') {
    res.writeHead(200, { 'Content-Type': MIME['.m3u8'] });
    res.end(`#EXTM3U
#EXT-X-VERSION:3
#EXT-X-MEDIA:TYPE=AUDIO,GROUP-ID="audio",NAME="English Stereo",LANGUAGE="en",DEFAULT=YES,URI="audio.m3u8"
#EXT-X-STREAM-INF:BANDWIDTH=4800000,RESOLUTION=1920x1080,FRAME-RATE=30.000,CODECS="avc1.640028,mp4a.40.2",AUDIO="audio"
1080p.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=2400000,RESOLUTION=1280x720,FRAME-RATE=30.000,CODECS="avc1.4d401f,mp4a.40.2",AUDIO="audio"
720p.m3u8
#EXT-X-STREAM-INF:BANDWIDTH=900000,RESOLUTION=640x360,FRAME-RATE=30.000,CODECS="avc1.42e01e,mp4a.40.2",AUDIO="audio"
360p.m3u8
`);
    return;
  }

  // HLS VOD Variant Playlists
  if (p === '/hls/1080p.m3u8' || p === '/hls/720p.m3u8' || p === '/hls/360p.m3u8' || p === '/hls/audio.m3u8') {
    const label = path.basename(p, '.m3u8');
    res.writeHead(200, { 'Content-Type': MIME['.m3u8'] });
    res.end(`#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:4
#EXT-X-MEDIA-SEQUENCE:0
#EXTINF:4.0,
/hls/seg/${label}-0.ts
#EXTINF:4.0,
/hls/seg/${label}-1.ts
#EXTINF:4.0,
/hls/seg/${label}-2.ts
#EXT-X-ENDLIST
`);
    return;
  }

  // HLS AES-128 Encrypted Playlist
  if (p === '/hls/encrypted.m3u8') {
    res.writeHead(200, { 'Content-Type': MIME['.m3u8'] });
    res.end(`#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:4
#EXT-X-MEDIA-SEQUENCE:0
#EXT-X-KEY:METHOD=AES-128,URI="/hls/key.bin",IV=0x00000000000000000000000000000000
#EXTINF:4.0,
/hls/enc/seg-0.ts
#EXTINF:4.0,
/hls/enc/seg-1.ts
#EXT-X-ENDLIST
`);
    return;
  }

  if (p === '/hls/key.bin') {
    res.writeHead(200, { 'Content-Type': 'application/octet-stream' });
    res.end(AES_KEY);
    return;
  }

  if (p.startsWith('/hls/enc/')) {
    const raw = makeMpegTsSegment(60);
    const cipher = crypto.createCipheriv('aes-128-cbc', AES_KEY, AES_IV);
    const encrypted = Buffer.concat([cipher.update(raw), cipher.final()]);
    res.writeHead(200, { 'Content-Type': MIME['.ts'], 'Content-Length': encrypted.length });
    res.end(encrypted);
    return;
  }

  // HLS Live Playlist (no ENDLIST!)
  if (p === '/hls/live.m3u8') {
    const seq = liveSeq++;
    res.writeHead(200, { 'Content-Type': MIME['.m3u8'], 'Cache-Control': 'no-store' });
    res.end(`#EXTM3U
#EXT-X-VERSION:3
#EXT-X-TARGETDURATION:2
#EXT-X-MEDIA-SEQUENCE:${seq}
#EXTINF:2.0,
/hls/seg/live-${seq}.ts
#EXTINF:2.0,
/hls/seg/live-${seq + 1}.ts
`);
    return;
  }

  // DRM-flagged HLS Playlist
  if (p === '/hls/drm.m3u8') {
    res.writeHead(200, { 'Content-Type': MIME['.m3u8'] });
    res.end(`#EXTM3U
#EXT-X-VERSION:5
#EXT-X-TARGETDURATION:4
#EXT-X-KEY:METHOD=SAMPLE-AES,URI="skd://example.com/key",KEYFORMAT="com.apple.streamingkeydelivery"
#EXTINF:4.0,
/hls/seg/drm-0.ts
#EXT-X-ENDLIST
`);
    return;
  }

  // Serve real MPEG-TS packets
  if (p.startsWith('/hls/seg/')) {
    const seg = makeMpegTsSegment(120);
    res.writeHead(200, { 'Content-Type': MIME['.ts'], 'Content-Length': seg.length });
    res.end(seg);
    return;
  }

  // DASH MPD Manifest (SegmentTemplate)
  if (p === '/dash/stream.mpd') {
    res.writeHead(200, { 'Content-Type': MIME['.mpd'] });
    res.end(`<?xml version="1.0" encoding="UTF-8"?>
<MPD xmlns="urn:mpeg:dash:schema:mpd:2011" type="static" mediaPresentationDuration="PT12S" minBufferTime="PT2S">
  <Period id="0" duration="PT12S">
    <AdaptationSet mimeType="video/mp4" contentType="video">
      <Representation id="v1080" bandwidth="5000000" width="1920" height="1080" codecs="avc1.640028">
        <SegmentTemplate timescale="1" duration="4" startNumber="1" initialization="/dash/$RepresentationID$/init.m4s" media="/dash/$RepresentationID$/seg-$Number$.m4s"/>
      </Representation>
      <Representation id="v720" bandwidth="2200000" width="1280" height="720" codecs="avc1.4d401f">
        <SegmentTemplate timescale="1" duration="4" startNumber="1" initialization="/dash/$RepresentationID$/init.m4s" media="/dash/$RepresentationID$/seg-$Number$.m4s"/>
      </Representation>
    </AdaptationSet>
    <AdaptationSet mimeType="audio/mp4" contentType="audio" lang="en">
      <Representation id="a128" bandwidth="128000" codecs="mp4a.40.2">
        <SegmentTemplate timescale="1" duration="4" startNumber="1" initialization="/dash/$RepresentationID$/init.m4s" media="/dash/$RepresentationID$/seg-$Number$.m4s"/>
      </Representation>
    </AdaptationSet>
  </Period>
</MPD>`);
    return;
  }

  // DASH init/media segments (returns minimal valid bytes for assembly verification)
  if (p.startsWith('/dash/')) {
    const isInit = p.endsWith('init.m4s');
    const tag = isInit ? 'INIT' : 'MDAT';
    const data = Buffer.alloc(isInit ? 64 : 4096);
    data.writeUInt32BE(data.length, 0);
    data.write(isInit ? 'ftyp' : 'moof', 4);
    data.write(tag, 8);
    res.writeHead(200, { 'Content-Type': MIME['.m4s'], 'Content-Length': data.length });
    res.end(data);
    return;
  }

  res.writeHead(404);
  res.end('Not found');
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`VidPull test server running at http://127.0.0.1:${PORT}/`);
});
