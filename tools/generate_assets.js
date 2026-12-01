'use strict';
// Generator asset grafis (PNG) tanpa dependency. Jalankan: node tools/generate_assets.js
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const OUT = path.join(__dirname, '..', 'public', 'assets');

// ---------- PNG encoder ----------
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
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
function encodePNG(w, h, rgba) {
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 4 + 1)] = 0;
    rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; ihdr[9] = 6; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0))
  ]);
}

// ---------- Canvas mini ----------
class Img {
  constructor(w, h) { this.w = w; this.h = h; this.d = Buffer.alloc(w * h * 4); }
  px(x, y, c) {
    x = Math.round(x); y = Math.round(y);
    if (x < 0 || y < 0 || x >= this.w || y >= this.h) return;
    const a = c[3] === undefined ? 255 : c[3];
    const i = (y * this.w + x) * 4;
    if (a >= 255) { this.d[i] = c[0]; this.d[i + 1] = c[1]; this.d[i + 2] = c[2]; this.d[i + 3] = 255; return; }
    const da = this.d[i + 3] / 255, sa = a / 255, oa = sa + da * (1 - sa);
    if (oa <= 0) return;
    for (let k = 0; k < 3; k++) this.d[i + k] = Math.round((c[k] * sa + this.d[i + k] * da * (1 - sa)) / oa);
    this.d[i + 3] = Math.round(oa * 255);
  }
  rect(x, y, w, h, c) { for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.px(x + i, y + j, c); }
  ellipse(cx, cy, rx, ry, c) {
    for (let y = Math.floor(cy - ry); y <= Math.ceil(cy + ry); y++)
      for (let x = Math.floor(cx - rx); x <= Math.ceil(cx + rx); x++) {
        const dx = (x - cx) / rx, dy = (y - cy) / ry;
        if (dx * dx + dy * dy <= 1) this.px(x, y, c);
      }
  }
  line(x0, y0, x1, y1, c) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0), 1);
    for (let i = 0; i <= n; i++) this.px(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c);
  }
  poly(pts, c) {
    let minY = Infinity, maxY = -Infinity;
    for (const p of pts) { minY = Math.min(minY, p[1]); maxY = Math.max(maxY, p[1]); }
    for (let y = Math.floor(minY); y <= Math.ceil(maxY); y++) {
      const xs = [];
      for (let i = 0; i < pts.length; i++) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) xs.push(a[0] + (y - a[1]) / (b[1] - a[1]) * (b[0] - a[0]));
      }
      xs.sort((p, q) => p - q);
      for (let i = 0; i + 1 < xs.length; i += 2) for (let x = Math.round(xs[i]); x <= Math.round(xs[i + 1]); x++) this.px(x, y, c);
    }
  }
  blit(src, dx, dy) {
    for (let y = 0; y < src.h; y++) for (let x = 0; x < src.w; x++) {
      const i = (y * src.w + x) * 4;
      if (src.d[i + 3]) this.px(dx + x, dy + y, [src.d[i], src.d[i + 1], src.d[i + 2], src.d[i + 3]]);
    }
  }
  // outline hitam tipis di sekeliling bentuk
  outline(c) {
    const copy = Buffer.from(this.d);
    for (let y = 0; y < this.h; y++) for (let x = 0; x < this.w; x++) {
      const i = (y * this.w + x) * 4;
      if (copy[i + 3]) continue;
      let near = false;
      for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = x + ox, ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= this.w || ny >= this.h) continue;
        if (copy[(ny * this.w + nx) * 4 + 3] > 200) { near = true; break; }
      }
      if (near) { this.d[i] = c[0]; this.d[i + 1] = c[1]; this.d[i + 2] = c[2]; this.d[i + 3] = c[3] === undefined ? 255 : c[3]; }
    }
  }
  save(file) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, encodePNG(this.w, this.h, this.d));
  }
}

// RNG deterministik agar asset konsisten
let seed = 1234567;
function rnd() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; }
function hex(h) { return [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)]; }
function shade(c, f) { return [Math.max(0, Math.min(255, c[0] * f)), Math.max(0, Math.min(255, c[1] * f)), Math.max(0, Math.min(255, c[2] * f))].map(Math.round); }
const OL = [20, 16, 28];

// ---------- Tile isometrik (64x32) ----------
function isoTile(base, variant) {
  const img = new Img(64, 32);
  const top = [[32, 0], [63, 15], [32, 31], [0, 15]];
  img.poly(top, base);
  seed = 777 + variant * 97;
  for (let i = 0; i < 70; i++) {
    const x = Math.floor(rnd() * 64), y = Math.floor(rnd() * 32);
    const dx = Math.abs(x - 32) / 32, dy = Math.abs(y - 15.5) / 16;
    if (dx + dy > 0.92) continue;
    img.px(x, y, shade(base, 0.88 + rnd() * 0.24));
  }
  return img;
}
function tileGrass(c) { return isoTile(hex(c), 1); }
function tileStone() {
  const img = isoTile([150, 146, 140], 2);
  for (const [x1, y1, x2, y2] of [[16, 8, 40, 20], [24, 14, 48, 10], [10, 15, 30, 24]]) img.line(x1, y1, x2, y2, [120, 116, 110]);
  return img;
}
function tileWater() {
  const img = isoTile([60, 120, 190], 3);
  for (let i = 0; i < 6; i++) { const x = 14 + i * 7, y = 10 + (i % 3) * 4; img.line(x, y, x + 5, y, [150, 200, 240]); }
  return img;
}
function tileSand() { return isoTile([214, 196, 130], 4); }
function tileDirt() { return isoTile([140, 104, 70], 5); }
function tileCrypt() {
  const img = isoTile([96, 90, 112], 6);
  img.line(20, 12, 44, 12, [70, 64, 84]);
  img.line(28, 20, 40, 20, [70, 64, 84]);
  return img;
}
function tileLava() {
  const img = isoTile([150, 60, 40], 7);
  for (let i = 0; i < 8; i++) { const x = 14 + i * 5, y = 8 + (i * 7) % 16; img.rect(x, y, 3, 2, [255, 150, 50]); }
  return img;
}

// ---------- Dekorasi ----------
function tree() {
  const img = new Img(48, 64);
  img.rect(21, 38, 6, 22, [96, 62, 36]);
  img.rect(21, 38, 2, 22, [120, 80, 48]);
  img.ellipse(24, 26, 20, 20, [46, 110, 52]);
  img.ellipse(18, 22, 12, 12, [66, 140, 70]);
  img.ellipse(30, 30, 11, 10, [38, 94, 44]);
  img.outline(OL);
  return img;
}
function rock() {
  const img = new Img(40, 32);
  img.poly([[4, 26], [10, 10], [22, 4], [34, 12], [37, 26]], [130, 128, 134]);
  img.poly([[10, 10], [22, 4], [24, 14], [12, 20]], [170, 168, 174]);
  img.outline(OL);
  return img;
}
function house() {
  const img = new Img(96, 96);
  img.poly([[8, 50], [48, 70], [88, 50], [88, 82], [48, 94], [8, 82]], [196, 168, 120]);
  img.poly([[48, 70], [88, 50], [88, 82], [48, 94]], [160, 132, 94]);
  img.poly([[0, 50], [48, 20], [96, 50], [48, 72]], [176, 70, 60]);
  img.poly([[48, 20], [96, 50], [48, 72]], [140, 52, 46]);
  img.rect(40, 72, 14, 16, [90, 60, 36]);
  img.rect(16, 62, 10, 10, [150, 210, 240]);
  img.outline(OL);
  return img;
}
function npcShop() {
  const img = new Img(40, 56);
  img.rect(8, 44, 24, 8, [90, 70, 50]);
  img.rect(10, 22, 20, 24, [60, 90, 170]);
  img.ellipse(20, 14, 9, 9, [240, 205, 170]);
  img.poly([[8, 10], [20, 0], [32, 10], [20, 12]], [120, 60, 150]);
  img.rect(14, 12, 3, 3, OL); img.rect(23, 12, 3, 3, OL);
  img.outline(OL);
  return img;
}
function fountain() {
  const img = new Img(64, 56);
  img.ellipse(32, 40, 28, 12, [150, 146, 140]);
  img.ellipse(32, 38, 22, 8, [70, 140, 210]);
  img.rect(30, 14, 4, 24, [170, 166, 160]);
  img.ellipse(32, 12, 6, 4, [150, 210, 245]);
  img.outline(OL);
  return img;
}

// ---------- Karakter (4 class, 4 arah x 2 frame jalan) ----------
// Sprite 32x48. dir: 0=down 1=left 2=right 3=up
const CLASS_STYLE = {
  1: { name: 'warrior', cloth: [176, 60, 56], accent: [190, 190, 200], hair: [90, 60, 40] },
  2: { name: 'mage',    cloth: [90, 70, 190], accent: [240, 210, 90], hair: [230, 230, 240] },
  3: { name: 'archer',  cloth: [60, 140, 80], accent: [150, 100, 50], hair: [200, 140, 60] },
  4: { name: 'priest',  cloth: [236, 236, 244], accent: [240, 200, 70], hair: [120, 80, 50] }
};

function drawHuman(img, ox, oy, st, dir, frame) {
  const skin = [244, 208, 176];
  const bob = frame === 1 ? -1 : 0;
  const step = frame === 1 ? 2 : -2;
  // kaki
  const legC = shade(st.cloth, 0.6);
  if (dir === 1 || dir === 2) {
    img.rect(ox + 11 + step, oy + 36, 5, 10, legC);
    img.rect(ox + 16 - step, oy + 36, 5, 10, legC);
  } else {
    img.rect(ox + 10, oy + 36 + (frame ? 1 : 0), 5, 10 - (frame ? 1 : 0), legC);
    img.rect(ox + 17, oy + 36 + (frame ? 0 : 1), 5, 10 - (frame ? 0 : 1), legC);
  }
  // badan
  img.rect(ox + 8, oy + 20 + bob, 16, 18, st.cloth);
  img.rect(ox + 8, oy + 20 + bob, 16, 3, shade(st.cloth, 1.2));
  img.rect(ox + 8, oy + 33 + bob, 16, 2, st.accent);
  // lengan
  img.rect(ox + 5, oy + 21 + bob, 4, 12, shade(st.cloth, 0.85));
  img.rect(ox + 23, oy + 21 + bob, 4, 12, shade(st.cloth, 0.85));
  // kepala
  img.ellipse(ox + 16, oy + 13 + bob, 8, 8, skin);
  // rambut / topi
  if (dir === 3) {
    img.ellipse(ox + 16, oy + 12 + bob, 8, 8, st.hair);
  } else {
    img.poly([[ox + 7, oy + 12 + bob], [ox + 9, oy + 4 + bob], [ox + 23, oy + 4 + bob], [ox + 25, oy + 12 + bob], [ox + 22, oy + 8 + bob], [ox + 10, oy + 8 + bob]], st.hair);
    // mata
    if (dir === 0) { img.rect(ox + 12, oy + 13 + bob, 2, 3, OL); img.rect(ox + 18, oy + 13 + bob, 2, 3, OL); }
    if (dir === 1) { img.rect(ox + 11, oy + 13 + bob, 2, 3, OL); }
    if (dir === 2) { img.rect(ox + 19, oy + 13 + bob, 2, 3, OL); }
  }
  // aksesori per class
  if (st.name === 'warrior') {
    img.rect(ox + 6, oy + 3 + bob, 20, 4, st.accent); // helm band
    img.rect(ox + 14, oy + 0 + bob, 4, 5, [200, 60, 60]);
  } else if (st.name === 'mage') {
    img.poly([[ox + 16, oy - 2 + bob], [ox + 5, oy + 8 + bob], [ox + 27, oy + 8 + bob]], st.cloth);
    img.rect(ox + 4, oy + 8 + bob, 24, 3, shade(st.cloth, 0.8));
  } else if (st.name === 'archer') {
    img.poly([[ox + 6, oy + 9 + bob], [ox + 16, oy + 0 + bob], [ox + 26, oy + 9 + bob]], [40, 100, 56]);
  } else {
    img.rect(ox + 14, oy + 22 + bob, 4, 10, st.accent);
    img.rect(ox + 11, oy + 25 + bob, 10, 4, st.accent);
    img.rect(ox + 7, oy + 2 + bob, 18, 3, st.accent);
  }
}

function characterSheet(classId) {
  const st = CLASS_STYLE[classId];
  const img = new Img(32 * 8, 48);
  for (let dir = 0; dir < 4; dir++) {
    for (let f = 0; f < 2; f++) {
      const tmp = new Img(32, 48);
      drawHuman(tmp, 0, 2, st, dir, f);
      tmp.outline(OL);
      img.blit(tmp, (dir * 2 + f) * 32, 0);
    }
  }
  return img;
}

// ---------- Monster ----------
function mobSlime(c) {
  const img = new Img(48, 40);
  img.ellipse(24, 28, 20, 12, c);
  img.ellipse(24, 22, 15, 14, c);
  img.ellipse(18, 18, 5, 4, shade(c, 1.4));
  img.rect(16, 24, 4, 5, OL); img.rect(28, 24, 4, 5, OL);
  img.rect(17, 25, 2, 2, [255, 255, 255]); img.rect(29, 25, 2, 2, [255, 255, 255]);
  img.outline(OL);
  return img;
}
function mobWolf(c) {
  const img = new Img(64, 48);
  img.ellipse(30, 28, 20, 10, c);
  img.ellipse(50, 22, 9, 8, shade(c, 1.1));
  img.poly([[46, 16], [48, 6], [52, 15]], shade(c, 0.8));
  img.poly([[52, 15], [56, 6], [58, 17]], shade(c, 0.8));
  img.poly([[56, 24], [64, 28], [56, 29]], shade(c, 0.9));
  img.rect(10, 34, 5, 12, shade(c, 0.75)); img.rect(20, 36, 5, 10, shade(c, 0.75));
  img.rect(36, 36, 5, 10, shade(c, 0.75)); img.rect(44, 34, 5, 12, shade(c, 0.75));
  img.poly([[12, 24], [2, 14], [4, 28]], shade(c, 0.85));
  img.rect(51, 20, 3, 3, [255, 60, 40]);
  img.outline(OL);
  return img;
}
function mobGoblin(c) {
  const img = new Img(40, 52);
  img.rect(12, 36, 5, 12, shade(c, 0.6)); img.rect(22, 36, 5, 12, shade(c, 0.6));
  img.rect(9, 20, 22, 18, [120, 80, 50]);
  img.ellipse(20, 14, 10, 10, c);
  img.poly([[8, 14], [-2, 8], [8, 6]], c);
  img.poly([[32, 14], [42, 8], [32, 6]], c);
  img.rect(14, 12, 4, 4, [255, 230, 60]); img.rect(23, 12, 4, 4, [255, 230, 60]);
  img.rect(15, 13, 2, 2, OL); img.rect(24, 13, 2, 2, OL);
  img.line(33, 22, 36, 44, [160, 160, 170]); img.rect(32, 20, 4, 8, [100, 70, 40]);
  img.outline(OL);
  return img;
}
function mobSkeleton(c) {
  const img = new Img(40, 56);
  img.rect(13, 38, 4, 14, c); img.rect(23, 38, 4, 14, c);
  img.rect(11, 20, 18, 4, c); img.rect(11, 27, 18, 3, c); img.rect(11, 33, 18, 3, c);
  img.rect(19, 20, 3, 18, shade(c, 0.8));
  img.ellipse(20, 12, 9, 9, c);
  img.rect(14, 10, 4, 5, OL); img.rect(22, 10, 4, 5, OL);
  img.rect(16, 18, 8, 2, OL);
  img.rect(6, 22, 5, 12, shade(c, 0.9)); img.rect(29, 22, 5, 12, shade(c, 0.9));
  img.line(35, 34, 38, 8, [180, 180, 190]);
  img.outline(OL);
  return img;
}
function mobDrake(c) {
  const img = new Img(80, 64);
  img.ellipse(36, 38, 24, 14, c);
  img.poly([[20, 30], [6, 6], [30, 24]], shade(c, 0.8));
  img.poly([[40, 28], [62, 4], [56, 32]], shade(c, 0.8));
  img.ellipse(62, 30, 11, 9, shade(c, 1.1));
  img.poly([[56, 24], [58, 12], [62, 22]], [240, 230, 200]);
  img.poly([[66, 30], [78, 36], [66, 38]], shade(c, 0.9));
  img.poly([[14, 40], [0, 54], [18, 46]], shade(c, 0.85));
  img.rect(18, 48, 7, 14, shade(c, 0.7)); img.rect(44, 48, 7, 14, shade(c, 0.7));
  img.rect(62, 27, 4, 4, [255, 220, 40]);
  img.outline(OL);
  return img;
}
function bossDragon() {
  const c = [196, 60, 36];
  const img = new Img(192, 160);
  img.poly([[60, 90], [10, 20], [80, 70]], shade(c, 0.7));
  img.poly([[120, 80], [180, 10], [150, 90]], shade(c, 0.7));
  img.poly([[70, 70], [30, 40], [90, 60]], shade(c, 0.55));
  img.ellipse(92, 100, 58, 34, c);
  img.ellipse(92, 108, 40, 20, [236, 190, 110]);
  img.poly([[40, 110], [0, 150], [50, 130]], shade(c, 0.8));
  img.rect(46, 124, 18, 34, shade(c, 0.65)); img.rect(110, 124, 18, 34, shade(c, 0.65));
  img.poly([[120, 76], [136, 40], [160, 40], [166, 60], [150, 80]], shade(c, 1.05));
  img.poly([[136, 40], [132, 18], [142, 36]], [240, 230, 200]);
  img.poly([[156, 40], [166, 18], [162, 42]], [240, 230, 200]);
  img.poly([[158, 58], [190, 66], [156, 74]], shade(c, 0.9));
  img.rect(150, 48, 7, 7, [255, 230, 60]);
  for (let i = 0; i < 6; i++) img.poly([[52 + i * 14, 70 - (i % 2) * 6], [58 + i * 14, 56 - (i % 2) * 6], [64 + i * 14, 72]], [250, 150, 60]);
  img.outline(OL);
  return img;
}

// ---------- Ikon item (32x32) ----------
function iconBase() { const i = new Img(32, 32); return i; }
function iconPotion(c, big) {
  const i = iconBase();
  i.rect(13, 3, 6, 6, [190, 150, 100]);
  i.ellipse(16, 20, big ? 11 : 9, big ? 11 : 9, [210, 230, 245, 230]);
  i.ellipse(16, 22, big ? 9 : 7, big ? 8 : 6, c);
  i.ellipse(12, 17, 2, 3, [255, 255, 255, 190]);
  i.outline(OL);
  return i;
}
function iconSword(blade, hilt) {
  const i = iconBase();
  i.line(7, 25, 24, 8, blade); i.line(8, 25, 25, 8, blade); i.line(9, 25, 26, 8, shade(blade, 1.15));
  i.line(6, 14, 14, 22, hilt); i.line(7, 14, 15, 22, hilt);
  i.rect(3, 24, 6, 6, [110, 70, 40]);
  i.outline(OL);
  return i;
}
function iconStaff(gem, wood) {
  const i = iconBase();
  i.line(8, 28, 22, 8, wood); i.line(9, 28, 23, 8, wood);
  i.ellipse(23, 8, 5, 5, gem);
  i.ellipse(22, 7, 2, 2, [255, 255, 255, 200]);
  i.outline(OL);
  return i;
}
function iconBow(wood, str) {
  const i = iconBase();
  for (let t = 0; t <= 20; t++) {
    const a = -Math.PI / 2 + (t / 20) * Math.PI;
    i.px(10 + Math.cos(a) * 12, 16 + Math.sin(a) * 13, wood);
    i.px(11 + Math.cos(a) * 12, 16 + Math.sin(a) * 13, wood);
  }
  i.line(10, 3, 10, 29, str);
  i.line(10, 16, 28, 16, [190, 190, 200]);
  i.poly([[28, 13], [31, 16], [28, 19]], [210, 210, 220]);
  i.outline(OL);
  return i;
}
function iconMace(head, wood) {
  const i = iconBase();
  i.line(8, 28, 20, 12, wood); i.line(9, 28, 21, 12, wood);
  i.ellipse(22, 10, 6, 6, head);
  i.rect(21, 4, 2, 12, shade(head, 1.3)); i.rect(16, 9, 12, 2, shade(head, 1.3));
  i.outline(OL);
  return i;
}
function iconArmor(c) {
  const i = iconBase();
  i.poly([[6, 8], [12, 5], [20, 5], [26, 8], [28, 14], [24, 16], [24, 28], [8, 28], [8, 16], [4, 14]], c);
  i.rect(13, 5, 6, 5, shade(c, 0.6));
  i.rect(10, 18, 12, 2, shade(c, 1.25));
  i.outline(OL);
  return i;
}
function iconRing(band, gem) {
  const i = iconBase();
  i.ellipse(16, 19, 9, 9, band); i.ellipse(16, 19, 5, 5, [0, 0, 0, 0]);
  for (let y = 14; y <= 24; y++) for (let x = 11; x <= 21; x++) if (Math.hypot(x - 16, y - 19) < 5) i.d[(y * 32 + x) * 4 + 3] = 0;
  i.ellipse(16, 9, 4, 4, gem);
  i.outline(OL);
  return i;
}
function iconAmulet(chain, gem) {
  const i = iconBase();
  i.line(6, 4, 16, 18, chain); i.line(26, 4, 16, 18, chain);
  i.poly([[16, 16], [22, 22], [16, 30], [10, 22]], gem);
  i.poly([[16, 16], [22, 22], [16, 23]], shade(gem, 1.35));
  i.outline(OL);
  return i;
}
function iconMat(c, kind) {
  const i = iconBase();
  if (kind === 'gel') { i.ellipse(16, 20, 10, 8, c); i.ellipse(16, 15, 7, 7, c); i.ellipse(13, 13, 2, 2, shade(c, 1.5)); }
  else if (kind === 'fang') { i.poly([[10, 6], [22, 6], [17, 28]], c); i.poly([[10, 6], [16, 6], [16, 26]], shade(c, 1.2)); }
  else if (kind === 'ear') { i.poly([[6, 20], [14, 6], [26, 22], [16, 26]], c); i.poly([[12, 14], [14, 10], [20, 20]], shade(c, 0.7)); }
  else if (kind === 'bone') { i.line(8, 24, 24, 8, c); i.line(9, 24, 25, 8, c); i.ellipse(7, 25, 4, 4, c); i.ellipse(25, 7, 4, 4, c); i.ellipse(7, 21, 3, 3, c); i.ellipse(27, 11, 3, 3, c); }
  else if (kind === 'scale') { i.poly([[16, 3], [28, 12], [24, 27], [8, 27], [4, 12]], c); i.line(16, 6, 16, 24, shade(c, 1.4)); i.line(8, 14, 24, 14, shade(c, 0.7)); }
  else if (kind === 'heart') { i.ellipse(11, 12, 7, 7, c); i.ellipse(21, 12, 7, 7, c); i.poly([[4, 15], [28, 15], [16, 29]], c); i.ellipse(10, 10, 2, 2, [255, 200, 200]); }
  i.outline(OL);
  return i;
}

// ---------- Efek ----------
function fxRing() {
  const img = new Img(96, 48);
  for (let t = 0; t < 360; t += 2) {
    const a = t * Math.PI / 180;
    for (let k = 0; k < 3; k++) img.px(48 + Math.cos(a) * (44 - k), 24 + Math.sin(a) * (22 - k / 2), [255, 255, 255, 220 - k * 60]);
  }
  return img;
}
function fxSpark(c) {
  const img = new Img(32, 32);
  for (let r = 14; r > 0; r--) img.ellipse(16, 16, r, r, [c[0], c[1], c[2], Math.round(255 * Math.pow(1 - r / 14, 1.5))]);
  img.ellipse(16, 16, 3, 3, [255, 255, 255]);
  return img;
}
function fxArrow() {
  const img = new Img(24, 8);
  img.line(0, 4, 20, 4, [210, 190, 150]); img.poly([[18, 1], [24, 4], [18, 7]], [220, 220, 230]);
  img.px(1, 3, [255, 255, 255]); img.px(1, 5, [255, 255, 255]);
  return img;
}
function shadow() {
  const img = new Img(40, 20);
  img.ellipse(20, 10, 18, 8, [0, 0, 0, 90]);
  return img;
}

// ---------- Tulis semua ----------
function write(rel, img) { img.save(path.join(OUT, rel)); }

function main() {
  fs.mkdirSync(OUT, { recursive: true });
  // tile
  write('tiles/grass.png', tileGrass('#5fa14a'));
  write('tiles/forest.png', tileGrass('#3f7d36'));
  write('tiles/plains.png', tileGrass('#bba84e'));
  write('tiles/stone.png', tileStone());
  write('tiles/water.png', tileWater());
  write('tiles/sand.png', tileSand());
  write('tiles/dirt.png', tileDirt());
  write('tiles/crypt.png', tileCrypt());
  write('tiles/lava.png', tileLava());
  // dekorasi
  write('deco/tree.png', tree());
  write('deco/rock.png', rock());
  write('deco/house.png', house());
  write('deco/fountain.png', fountain());
  write('deco/npc_shop.png', npcShop());
  write('fx/shadow.png', shadow());
  // karakter
  for (const id of [1, 2, 3, 4]) write('chars/' + CLASS_STYLE[id].name + '.png', characterSheet(id));
  // monster
  write('mobs/slime.png', mobSlime(hex('#5fd16a')));
  write('mobs/wolf.png', mobWolf(hex('#9a9a9a')));
  write('mobs/goblin.png', mobGoblin(hex('#7ab648')));
  write('mobs/skeleton.png', mobSkeleton(hex('#e6e2d3')));
  write('mobs/drake.png', mobDrake(hex('#c0583c')));
  write('mobs/dragon_king.png', bossDragon());
  // ikon item
  write('icons/potion_red.png', iconPotion([220, 50, 60], false));
  write('icons/potion_blue.png', iconPotion([60, 100, 230], false));
  write('icons/potion_red2.png', iconPotion([240, 40, 90], true));
  write('icons/potion_blue2.png', iconPotion([60, 150, 250], true));
  write('icons/sword_iron.png', iconSword([170, 174, 184], [150, 110, 60]));
  write('icons/sword_steel.png', iconSword([210, 220, 235], [200, 160, 60]));
  write('icons/sword_epic.png', iconSword([255, 110, 60], [255, 210, 80]));
  write('icons/staff_oak.png', iconStaff([120, 200, 120], [130, 90, 50]));
  write('icons/staff_crystal.png', iconStaff([100, 180, 255], [150, 110, 70]));
  write('icons/staff_epic.png', iconStaff([200, 90, 255], [90, 60, 140]));
  write('icons/bow_short.png', iconBow([150, 100, 56], [230, 230, 230]));
  write('icons/bow_hunter.png', iconBow([110, 150, 70], [240, 240, 240]));
  write('icons/bow_epic.png', iconBow([90, 210, 230], [255, 255, 255]));
  write('icons/mace_wood.png', iconMace([150, 110, 70], [120, 84, 50]));
  write('icons/mace_holy.png', iconMace([240, 220, 120], [200, 180, 100]));
  write('icons/mace_epic.png', iconMace([255, 250, 200], [255, 220, 120]));
  write('icons/armor_leather.png', iconArmor([150, 100, 60]));
  write('icons/armor_chain.png', iconArmor([160, 166, 178]));
  write('icons/armor_plate.png', iconArmor([200, 210, 225]));
  write('icons/armor_epic.png', iconArmor([200, 60, 40]));
  write('icons/ring_silver.png', iconRing([200, 204, 214], [100, 180, 250]));
  write('icons/amulet_ruby.png', iconAmulet([210, 170, 70], [220, 40, 70]));
  write('icons/amulet_epic.png', iconAmulet([255, 210, 90], [255, 140, 40]));
  write('icons/mat_gel.png', iconMat([100, 220, 120], 'gel'));
  write('icons/mat_fang.png', iconMat([235, 230, 215], 'fang'));
  write('icons/mat_ear.png', iconMat([120, 180, 80], 'ear'));
  write('icons/mat_bone.png', iconMat([230, 226, 210], 'bone'));
  write('icons/mat_scale.png', iconMat([210, 70, 50], 'scale'));
  write('icons/mat_heart.png', iconMat([230, 40, 70], 'heart'));
  // efek
  write('fx/ring.png', fxRing());
  write('fx/spark_fire.png', fxSpark([255, 140, 40]));
  write('fx/spark_heal.png', fxSpark([120, 255, 160]));
  write('fx/spark_magic.png', fxSpark([170, 120, 255]));
  write('fx/spark_hit.png', fxSpark([255, 230, 120]));
  write('fx/arrow.png', fxArrow());
  // favicon/logo
  const logo = new Img(64, 64);
  logo.ellipse(32, 32, 28, 28, [60, 40, 110]);
  logo.poly([[32, 8], [40, 28], [58, 32], [40, 38], [32, 56], [24, 38], [6, 32], [24, 28]], [250, 210, 90]);
  logo.outline(OL);
  write('logo.png', logo);
  console.log('Asset grafis selesai dibuat di ' + OUT);
}

main();
