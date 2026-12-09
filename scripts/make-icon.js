// Generates the app icon (PNG + multi-size ICO) with no image libraries.
// Design: dark-teal rounded square with an amber graduation cap.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const crcTable = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePng(w, h, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; // 8-bit RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level: 9 })), chunk('IEND', Buffer.alloc(0))
  ]);
}

// ---- shapes (coordinates in a 256 x 256 design space) ----
const inRoundRect = (x, y, r = 56) => {
  if (x < 0 || y < 0 || x > 256 || y > 256) return false;
  const cx = Math.min(Math.max(x, r), 256 - r), cy = Math.min(Math.max(y, r), 256 - r);
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
};
const inPoly = (x, y, pts) => {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i], [xj, yj] = pts[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
};
const inCircle = (x, y, cx, cy, r) => (x - cx) ** 2 + (y - cy) ** 2 <= r * r;
const inRect = (x, y, x0, y0, x1, y1) => x >= x0 && x <= x1 && y >= y0 && y <= y1;

const CAP_TOP = [[128, 58], [226, 98], [128, 138], [30, 98]];
const CAP_BASE = [[72, 120], [128, 144], [184, 120], [184, 170], [128, 196], [72, 170]];

function colorAt(x, y) {
  if (!inRoundRect(x, y)) return null;
  const t = y / 256;
  // teal gradient background
  let c = [0x12 + (0x0b - 0x12) * t, 0x30 + (0x1f - 0x30) * t, 0x3f + (0x2a - 0x3f) * t, 255];
  if (inPoly(x, y, CAP_BASE)) c = [0xd9, 0x9a, 0x2b, 255];
  if (inPoly(x, y, CAP_TOP)) c = [0xf2, 0xb5, 0x44, 255];
  // highlight line along the top of the cap
  if (inPoly(x, y, [[128, 70], [190, 98], [128, 126], [66, 98]]) && !inPoly(x, y, [[128, 80], [172, 98], [128, 116], [84, 98]])) {
    c = [0xff, 0xd9, 0x8a, 255];
  }
  // tassel
  if (inRect(x, y, 208, 100, 214, 150) || inCircle(x, y, 211, 156, 9)) c = [0xe8, 0xf1, 0xf5, 255];
  return c;
}

function render(size) {
  const buf = Buffer.alloc(size * size * 4);
  const ss = 3; // supersampling
  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      let r = 0, g = 0, b = 0, a = 0;
      for (let sy = 0; sy < ss; sy++) {
        for (let sx = 0; sx < ss; sx++) {
          const x = ((px + (sx + 0.5) / ss) / size) * 256;
          const y = ((py + (sy + 0.5) / ss) / size) * 256;
          const c = colorAt(x, y);
          if (c) { r += c[0]; g += c[1]; b += c[2]; a += c[3]; }
        }
      }
      const n = ss * ss, i = (py * size + px) * 4;
      const cov = a / 255; // number of covered samples
      buf[i] = cov ? Math.round(r / cov) : 0;
      buf[i + 1] = cov ? Math.round(g / cov) : 0;
      buf[i + 2] = cov ? Math.round(b / cov) : 0;
      buf[i + 3] = Math.round((cov / n) * 255);
    }
  }
  return encodePng(size, size, buf);
}

function buildIco(sizes) {
  const pngs = sizes.map((s) => ({ s, data: render(s) }));
  const head = Buffer.alloc(6);
  head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(pngs.length, 4);
  let offset = 6 + pngs.length * 16;
  const entries = [], bodies = [];
  for (const { s, data } of pngs) {
    const e = Buffer.alloc(16);
    e[0] = s >= 256 ? 0 : s; e[1] = s >= 256 ? 0 : s; e[2] = 0; e[3] = 0;
    e.writeUInt16LE(1, 4); e.writeUInt16LE(32, 6);
    e.writeUInt32LE(data.length, 8); e.writeUInt32LE(offset, 12);
    offset += data.length;
    entries.push(e); bodies.push(data);
  }
  return Buffer.concat([head, ...entries, ...bodies]);
}

const root = path.join(__dirname, '..');
const png512 = render(512);
fs.mkdirSync(path.join(root, 'build'), { recursive: true });
fs.mkdirSync(path.join(root, 'assets'), { recursive: true });
fs.mkdirSync(path.join(root, 'src', 'renderer', 'assets'), { recursive: true });
fs.writeFileSync(path.join(root, 'build', 'icon.png'), png512);
fs.writeFileSync(path.join(root, 'build', 'icon.ico'), buildIco([256, 128, 64, 48, 32, 16]));
fs.writeFileSync(path.join(root, 'assets', 'icon.png'), png512);
fs.writeFileSync(path.join(root, 'src', 'renderer', 'assets', 'logo.png'), render(256));
console.log('Icon files written to build/, assets/ and src/renderer/assets/');
