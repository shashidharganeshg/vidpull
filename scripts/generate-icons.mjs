import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const outDir = path.resolve(process.cwd(), 'icons');
fs.mkdirSync(outDir, { recursive: true });

function crc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc ^= buf[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function encodePNG(width, height, rgba) {
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0;
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  return Buffer.concat([sig, pngChunk('IHDR', ihdr), pngChunk('IDAT', idat), pngChunk('IEND', Buffer.alloc(0))]);
}

function sdRoundedRect(px, py, cx, cy, hw, hh, r) {
  const dx = Math.max(Math.abs(px - cx) - hw + r, 0);
  const dy = Math.max(Math.abs(py - cy) - hh + r, 0);
  return Math.hypot(dx, dy) - r;
}

function sdSegment(px, py, ax, ay, bx, by) {
  const pax = px - ax;
  const pay = py - ay;
  const bax = bx - ax;
  const bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

function clamp01(v) {
  return Math.max(0, Math.min(1, v));
}

function generateIcon(size) {
  const buf = Buffer.alloc(size * size * 4);
  const samples = size <= 32 ? 4 : 2;
  const inv = 1 / (samples * samples);

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rAcc = 0, gAcc = 0, bAcc = 0, aAcc = 0;
      for (let sy = 0; sy < samples; sy++) {
        for (let sx = 0; sx < samples; sx++) {
          const u = (x + (sx + 0.5) / samples) / size;
          const v = (y + (sy + 0.5) / samples) / size;

          // Rounded square badge
          const dBadge = sdRoundedRect(u, v, 0.5, 0.5, 0.46, 0.46, 0.22);
          if (dBadge > 0) continue;

          // Indigo -> Cyan vibrant gradient
          const t = clamp01(u * 0.65 + v * 0.55);
          let r = mix(99, 14, t);
          let g = mix(102, 165, t);
          let b = mix(241, 233, t);

          // Subtle top-left gloss highlight
          const gloss = clamp01(1 - (u * 0.5 + v * 1.1)) * 0.18;
          r = mix(r, 255, gloss);
          g = mix(g, 255, gloss);
          b = mix(b, 255, gloss);

          // Subtle inner glow circle
          const distCenter = Math.hypot(u - 0.5, v - 0.42);
          if (distCenter < 0.35) {
            const glow = (1 - distCenter / 0.35) * 0.12;
            r = mix(r, 255, glow);
            g = mix(g, 255, glow);
            b = mix(b, 255, glow);
          }

          // White download arrow (clean geometric chevron + stem + tray)
          const stem = sdSegment(u, v, 0.5, 0.24, 0.5, 0.61);
          const leftWing = sdSegment(u, v, 0.31, 0.45, 0.5, 0.63);
          const rightWing = sdSegment(u, v, 0.69, 0.45, 0.5, 0.63);
          const trayLeft = sdSegment(u, v, 0.26, 0.74, 0.74, 0.74);
          const stroke = size <= 16 ? 0.068 : 0.058;
          const dArrow = Math.min(stem, leftWing, rightWing, trayLeft) - stroke;

          if (dArrow <= 0) {
            r = 255; g = 255; b = 255;
          }

          // Play accent dot (tiny coral-amber badge in top-right? No, keep ultra crisp!)
          rAcc += r; gAcc += g; bAcc += b; aAcc += 255;
        }
      }
      const idx = (y * size + x) * 4;
      if (aAcc > 0) {
        buf[idx] = Math.round(rAcc / (aAcc / 255));
        buf[idx + 1] = Math.round(gAcc / (aAcc / 255));
        buf[idx + 2] = Math.round(bAcc / (aAcc / 255));
        buf[idx + 3] = Math.round(aAcc * inv);
      }
    }
  }

  const png = encodePNG(size, size, buf);
  fs.writeFileSync(path.join(outDir, `icon-${size}.png`), png);
}

for (const s of [16, 32, 48, 128]) {
  generateIcon(s);
}
console.log('Generated icons in', outDir);
