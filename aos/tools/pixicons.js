#!/usr/bin/env node
/* 도트 아이콘 생성기 (파일럿): 32x32 격자에 도형으로 그리고 → 자동 외곽선/명암 → 4배 확대(128x128) PNG.
 * node aos/tools/pixicons.js <outdir> */
'use strict';
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const N = 32, S = 4;
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16)];
const mix = (c, t, k) => c.map((v, i) => Math.round(v + (t[i] - v) * k));
class Canvas {
  constructor() { this.p = new Array(N * N).fill(null); }
  set(x, y, c) { x = Math.round(x); y = Math.round(y); if (x >= 0 && y >= 0 && x < N && y < N) this.p[y * N + x] = hex(c); }
  get(x, y) { return x < 0 || y < 0 || x >= N || y >= N ? null : this.p[y * N + x]; }
  poly(pts, c) { let y0 = Math.floor(Math.min(...pts.map((p) => p[1]))), y1 = Math.ceil(Math.max(...pts.map((p) => p[1])));
    for (let y = y0; y <= y1; y++) for (let x = 0; x < N; x++) { let ins = false; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i], [xj, yj] = pts[j]; if ((yi > y + .5) !== (yj > y + .5) && x + .5 < (xj - xi) * (y + .5 - yi) / (yj - yi) + xi) ins = !ins; } if (ins) this.set(x, y, c); } }
  rect(x, y, w, h, c) { this.poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], c); }
  circle(cx, cy, r, c) { for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if ((x + .5 - cx) ** 2 + (y + .5 - cy) ** 2 <= r * r) this.set(x, y, c); }
  line(x0, y0, x1, y1, c) { const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)) * 2 || 1; for (let i = 0; i <= n; i++) this.set(x0 + (x1 - x0) * i / n, y0 + (y1 - y0) * i / n, c); }
  /* 좌상단 빛: 윗/왼쪽이 비어 있는 면은 밝게, 아래/오른쪽이 비면 어둡게, 마지막에 1px 외곽선 */
  finish(outline = '#10121c') {
    const src = this.p.slice(), o = hex(outline), out = new Array(N * N).fill(null);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const c = src[y * N + x]; if (!c) continue;
      const e = (a, b) => !(x + a < 0 || y + b < 0 || x + a >= N || y + b >= N) && !src[(y + b) * N + x + a];
      out[y * N + x] = (e(0, -1) || e(-1, 0)) ? mix(c, [255, 255, 255], .35) : (e(0, 1) || e(1, 0)) ? mix(c, [0, 0, 0], .3) : c; }
    this.p = out;
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) if (!src[y * N + x]) { for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (x + a >= 0 && y + b >= 0 && x + a < N && y + b < N && src[(y + b) * N + x + a]) { this.p[y * N + x] = o; break; } }
    return this;
  }
  png(scale = S) {
    const W = N * scale, raw = Buffer.alloc((W * 4 + 1) * W);
    for (let y = 0; y < W; y++) { raw[y * (W * 4 + 1)] = 0; for (let x = 0; x < W; x++) { const c = this.p[((y / scale) | 0) * N + ((x / scale) | 0)], i = y * (W * 4 + 1) + 1 + x * 4; if (c) { raw[i] = c[0]; raw[i + 1] = c[1]; raw[i + 2] = c[2]; raw[i + 3] = 255; } } }
    const crc = (b) => { let c, t = crc.t || (crc.t = Array.from({ length: 256 }, (_, n) => { c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; })); c = 0xffffffff; for (const v of b) c = t[(c ^ v) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
    const ch = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]), cr = Buffer.alloc(4); cr.writeUInt32BE(crc(td)); return Buffer.concat([l, td, cr]); };
    const h = Buffer.alloc(13); h.writeUInt32BE(W, 0); h.writeUInt32BE(W, 4); h[8] = 8; h[9] = 6;
    return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), ch('IHDR', h), ch('IDAT', zlib.deflateSync(raw)), ch('IEND', Buffer.alloc(0))]);
  }
}
const ICONS = {
  ingot(c) { c.poly([[5, 15], [23, 15], [23, 24], [5, 24]], '#8a93a6'); c.poly([[5, 15], [23, 15], [28, 10], [10, 10]], '#c6cedd'); c.poly([[23, 15], [28, 10], [28, 19], [23, 24]], '#5d6578'); c.line(7, 17, 20, 17, '#b4bdd0'); },
  feather(c) { c.poly([[27, 3], [15, 6], [8, 14], [6, 24], [12, 19], [19, 14], [25, 8]], '#e8d9b0'); for (let i = 0; i < 5; i++) c.line(24 - i * 3, 7 + i * 3, 21 - i * 3, 12 + i * 3, '#b89a62'); c.line(5, 28, 27, 4, '#7a5a30'); },
  vest(c) { c.poly([[10, 5], [14, 5], [16, 9], [18, 5], [22, 5], [28, 9], [25, 14], [23, 12], [23, 27], [9, 27], [9, 12], [7, 14], [4, 9]], '#9a6a3c'); c.poly([[14, 5], [16, 9], [18, 5], [17, 27], [15, 27]], '#6f4a28'); for (let y = 10; y < 26; y += 3) { c.set(16, y, '#d9b27a'); } c.line(9, 20, 23, 20, '#b8854c'); },
  fruit(c) { c.circle(16, 19, 9, '#d8343c'); c.circle(13, 15, 2.2, '#ff8a8e'); c.line(16, 11, 17, 5, '#6b4a22'); c.poly([[17, 6], [24, 4], [22, 10], [17, 8]], '#4fb85a'); },
  shard(c) { c.poly([[16, 3], [24, 12], [21, 28], [11, 28], [8, 12]], '#7a58e0'); c.poly([[16, 3], [8, 12], [16, 14]], '#b79bff'); c.poly([[16, 14], [24, 12], [21, 28], [16, 28]], '#5238b0'); c.line(16, 14, 16, 27, '#9a80f0'); },
  sword(c) { c.poly([[27, 4], [28, 8], [13, 22], [10, 19]], '#d5dcec'); c.line(26, 5, 12, 19, '#ffffff'); c.poly([[7, 17], [13, 23], [11, 25], [5, 19]], '#c8a24a'); c.poly([[8, 24], [10, 22], [13, 27], [10, 29]], '#6b4524'); },
  heart(c) { c.circle(11, 12, 6, '#3f9d4e'); c.circle(21, 12, 6, '#3f9d4e'); c.poly([[5, 14], [27, 14], [16, 28]], '#3f9d4e'); c.circle(10, 10, 2, '#8ee09a'); c.line(16, 28, 13, 31, '#6b4a22'); c.line(16, 28, 19, 31, '#6b4a22'); c.poly([[14, 12], [18, 12], [18, 18], [14, 18]], '#2a6e36'); },
  slime(c) { c.poly([[16, 3], [24, 15], [25, 22], [20, 28], [12, 28], [7, 22], [8, 15]], '#58d46a'); c.circle(12, 16, 2, '#c8ffd0'); c.circle(13, 22, 1.2, '#2a9a3e'); c.circle(19, 20, 1.6, '#2a9a3e'); },
};
const out = process.argv[2] || '.'; fs.mkdirSync(out, { recursive: true });
for (const [k, f] of Object.entries(ICONS)) { const c = new Canvas(); f(c); c.finish(); fs.writeFileSync(path.join(out, k + '.png'), c.png()); }
console.log(Object.keys(ICONS).length, 'icons ->', out);
