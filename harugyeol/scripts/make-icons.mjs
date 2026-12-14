// 앱 아이콘 PNG 를 외부 도구 없이 그린다 (public/icon.svg 와 같은 모양).
// 사용: npm run icons  →  public/icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png
import { deflateSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';

const CORAL = [0x17, 0x38, 0x4a]; // 진한 남색 (이름은 예전 그대로)
const WHITE = [0x8e, 0xd3, 0xd1]; // 아쿠아

const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = (buf) => {
  let c = -1;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
};
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function png(size, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    rgba.copy(raw, y * (size * 4 + 1) + 1, y * size * 4, (y + 1) * size * 4);
  }
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(px - ax - t * dx, py - ay - t * dy);
}
function inRoundRect(x, y, r) {
  const cx = Math.min(Math.max(x, r), 64 - r);
  const cy = Math.min(Math.max(y, r), 64 - r);
  return x >= 0 && x <= 64 && y >= 0 && y <= 64 && Math.hypot(x - cx, y - cy) <= r;
}

/** 64 단위 좌표의 아이콘을 그린다. maskable 은 배경을 꽉 채우고 그림을 80% 로 줄인다 */
function draw(size, { maskable = false } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const S = 4; // 안티앨리어싱 표본
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < S; sy++) {
        for (let sx = 0; sx < S; sx++) {
          let u = ((x + (sx + 0.5) / S) / size) * 64;
          let v = ((y + (sy + 0.5) / S) / size) * 64;
          const bg = maskable || inRoundRect(u, v, 16);
          if (maskable) {
            u = 32 + (u - 32) / 0.8;
            v = 32 + (v - 32) / 0.8;
          }
          let col = null;
          if (bg) col = CORAL;
          if (Math.hypot(u - 32, v - 34) <= 16) col = WHITE;
          const d = Math.min(segDist(u, v, 24, 34, 30, 40), segDist(u, v, 30, 40, 41, 28));
          if (d <= 2.5) col = CORAL;
          if (col) {
            r += col[0];
            g += col[1];
            b += col[2];
            a += 255;
          }
        }
      }
      const n = S * S;
      const i = (y * size + x) * 4;
      const cov = a / 255;
      buf[i] = cov ? Math.round(r / cov) : 0;
      buf[i + 1] = cov ? Math.round(g / cov) : 0;
      buf[i + 2] = cov ? Math.round(b / cov) : 0;
      buf[i + 3] = Math.round(a / n);
    }
  }
  return png(size, buf);
}

const out = (name) => new URL(`../public/${name}`, import.meta.url);
writeFileSync(out('icon-192.png'), draw(192));
writeFileSync(out('icon-512.png'), draw(512));
writeFileSync(out('icon-maskable-512.png'), draw(512, { maskable: true }));
writeFileSync(out('apple-touch-icon.png'), draw(180, { maskable: true }));
console.log('아이콘을 만들었습니다: public/icon-192.png, icon-512.png, icon-maskable-512.png, apple-touch-icon.png');
