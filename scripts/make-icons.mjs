// 앱 아이콘 생성 (외부 도구 없이 PNG 를 직접 그린다).
// 사용: node scripts/make-icons.mjs  →  public/ 의 웹 아이콘, android/ 가 있으면 mipmap 아이콘
import { deflateSync } from 'node:zlib';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const PINE = [0x1f, 0x3a, 0x34];
const PAPER = [0xee, 0xf1, 0xea];
const SUN = [0xf2, 0xb6, 0x32];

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
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}

// 부호 있는 거리 함수 (단위 좌표 0..1)
const sdRoundRect = (x, y, half, r) => {
  const qx = Math.abs(x - 0.5) - half + r;
  const qy = Math.abs(y - 0.5) - half + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - r;
};
const sdSegment = (px, py, ax, ay, bx, by) => {
  const pax = px - ax, pay = py - ay, bax = bx - ax, bay = by - ay;
  const h = Math.max(0, Math.min(1, (pax * bax + pay * bay) / (bax * bax + bay * bay)));
  return Math.hypot(pax - bax * h, pay - bay * h);
};

/**
 * bg: 'rounded' | 'square' | 'circle' | 'none'
 * scale: 마크(체크+점)의 크기 비율 (적응형 아이콘 전경은 안전 영역 안으로 줄인다)
 */
function render(size, { bg, scale = 1 }) {
  const out = Buffer.alloc(size * size * 4);
  const SS = 4;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const u = (x + (sx + 0.5) / SS) / size;
          const v = (y + (sy + 0.5) / SS) / size;
          let col = null;
          let inBg = false;
          if (bg === 'rounded') inBg = sdRoundRect(u, v, 0.5, 0.22) <= 0;
          else if (bg === 'square') inBg = true;
          else if (bg === 'circle') inBg = Math.hypot(u - 0.5, v - 0.5) <= 0.5;
          if (inBg) col = PINE;
          // 마크 좌표
          const mu = (u - 0.5) / scale + 0.5;
          const mv = (v - 0.5) / scale + 0.5;
          const w = 0.085;
          const d = Math.min(sdSegment(mu, mv, 0.27, 0.53, 0.43, 0.69), sdSegment(mu, mv, 0.43, 0.69, 0.71, 0.39));
          if (d <= w / 2) col = PAPER;
          if (Math.hypot(mu - 0.745, mv - 0.255) <= 0.07) col = SUN;
          if (col) {
            r += col[0];
            g += col[1];
            b += col[2];
            a += 255;
          }
        }
      }
      const n = SS * SS;
      const i = (y * size + x) * 4;
      const cov = a / 255;
      out[i] = cov ? Math.round(r / cov) : 0;
      out[i + 1] = cov ? Math.round(g / cov) : 0;
      out[i + 2] = cov ? Math.round(b / cov) : 0;
      out[i + 3] = Math.round(a / n);
    }
  }
  return png(size, out);
}

function write(path, buf) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, buf);
  console.log('wrote', path);
}

write('public/icon-192.png', render(192, { bg: 'rounded' }));
write('public/icon-512.png', render(512, { bg: 'rounded' }));
write('public/icon-maskable-512.png', render(512, { bg: 'square', scale: 0.72 }));

const res = 'android/app/src/main/res';
if (existsSync(res)) {
  const dens = { mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };
  for (const [d, k] of Object.entries(dens)) {
    write(join(res, `mipmap-${d}`, 'ic_launcher.png'), render(Math.round(48 * k), { bg: 'rounded', scale: 0.92 }));
    write(join(res, `mipmap-${d}`, 'ic_launcher_round.png'), render(Math.round(48 * k), { bg: 'circle', scale: 0.85 }));
    // 적응형 아이콘 전경: 108dp 캔버스, 안전 영역 66dp
    write(join(res, `mipmap-${d}`, 'ic_launcher_foreground.png'), render(Math.round(108 * k), { bg: 'none', scale: 0.6 }));
  }
}
