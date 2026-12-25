// Proud Cat, Obvious Crime Scene — a wordless picture drawn from scratch.
// Zero dependencies: a tiny supersampling raster canvas plus a hand-rolled
// PNG encoder (node:zlib only for DEFLATE). No text anywhere in the image.
import { mkdirSync, writeFileSync, chmodSync } from "node:fs";
import { deflateSync } from "node:zlib";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";

const W = 1024, H = 1024, SS = 2; // render at 2x, box-downsample for AA
const RW = W * SS, RH = H * SS;
const buf = new Float32Array(RW * RH * 3);

function hex(c) {
  return [parseInt(c.slice(1, 3), 16), parseInt(c.slice(3, 5), 16), parseInt(c.slice(5, 7), 16)];
}
function blend(x, y, col, a) {
  if (x < 0 || y < 0 || x >= RW || y >= RH || a <= 0) return;
  const i = (y * RW + x) * 3, ia = 1 - a;
  buf[i] = buf[i] * ia + col[0] * a;
  buf[i + 1] = buf[i + 1] * ia + col[1] * a;
  buf[i + 2] = buf[i + 2] * ia + col[2] * a;
}
// All drawing coordinates below are in final-image (1024) space.
function ellipse(cx, cy, rx, ry, color, a = 1, rot = 0) {
  const col = hex(color), cr = Math.cos(rot), sr = Math.sin(rot);
  const R = Math.max(rx, ry) * SS;
  const x0 = Math.floor(cx * SS - R), x1 = Math.ceil(cx * SS + R);
  const y0 = Math.floor(cy * SS - R), y1 = Math.ceil(cy * SS + R);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const dx = x / SS - cx, dy = y / SS - cy;
    const u = (dx * cr + dy * sr) / rx, v = (-dx * sr + dy * cr) / ry;
    if (u * u + v * v <= 1) blend(x, y, col, a);
  }
}
function poly(pts, color, a = 1) {
  const col = hex(color);
  let minX = 1e9, maxX = -1e9, minY = 1e9, maxY = -1e9;
  for (const [x, y] of pts) { minX = Math.min(minX, x); maxX = Math.max(maxX, x); minY = Math.min(minY, y); maxY = Math.max(maxY, y); }
  const x0 = Math.floor(minX * SS), x1 = Math.ceil(maxX * SS);
  const y0 = Math.floor(minY * SS), y1 = Math.ceil(maxY * SS);
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const px = x / SS, py = y / SS;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) inside = !inside;
    }
    if (inside) blend(x, y, col, a);
  }
}
function rect(x, y, w, h, color, a = 1) { poly([[x, y], [x + w, y], [x + w, y + h], [x, y + h]], color, a); }
function capsule(x1, y1, x2, y2, w, color, a = 1) {
  const col = hex(color), r = w / 2;
  const minX = Math.min(x1, x2) - r, maxX = Math.max(x1, x2) + r;
  const minY = Math.min(y1, y2) - r, maxY = Math.max(y1, y2) + r;
  const dx = x2 - x1, dy = y2 - y1, len2 = dx * dx + dy * dy || 1;
  for (let y = Math.floor(minY * SS); y <= Math.ceil(maxY * SS); y++)
    for (let x = Math.floor(minX * SS); x <= Math.ceil(maxX * SS); x++) {
      const px = x / SS, py = y / SS;
      let t = ((px - x1) * dx + (py - y1) * dy) / len2;
      t = Math.max(0, Math.min(1, t));
      const ex = px - (x1 + t * dx), ey = py - (y1 + t * dy);
      if (ex * ex + ey * ey <= r * r) blend(x, y, col, a);
    }
}
function strokePath(pts, w, color, a = 1) {
  for (let i = 0; i + 1 < pts.length; i++) capsule(pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1], w, color, a);
}
function bez(p0, p1, p2, p3, n = 40) {
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, u = 1 - t;
    pts.push([
      u * u * u * p0[0] + 3 * u * u * t * p1[0] + 3 * u * t * t * p2[0] + t * t * t * p3[0],
      u * u * u * p0[1] + 3 * u * u * t * p1[1] + 3 * u * t * t * p2[1] + t * t * t * p3[1],
    ]);
  }
  return pts;
}
function ellipseOutline(cx, cy, rx, ry, w, color, a = 1, rot = 0, a0 = 0, a1 = Math.PI * 2) {
  const pts = [], cr = Math.cos(rot), sr = Math.sin(rot), n = 90;
  for (let i = 0; i <= n; i++) {
    const t = a0 + (a1 - a0) * (i / n);
    const u = Math.cos(t) * rx, v = Math.sin(t) * ry;
    pts.push([cx + u * cr - v * sr, cy + u * sr + v * cr]);
  }
  strokePath(pts, w, color, a);
}
// Deterministic scatter (seeded LCG) so every run is byte-identical.
let seed = 20261225;
function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }

// ---- Scene ---------------------------------------------------------------
const INK = "#5b3a24";
function room() {
  rect(0, 0, W, 690, "#f7e8cd");                       // warm wall
  rect(0, 690, W, H - 690, "#b57e4e");                 // wooden floor
  for (let i = 0; i < 6; i++) rect(0, 690 + i * 56, W, 5, "#9a683c", 0.55);
  for (let i = 0; i < 9; i++) rect(60 + i * 118 + (i % 2) * 40, 690, 5, H - 690, "#9a683c", 0.3);
  rect(0, 662, W, 30, "#e8d3ae");                      // baseboard
  rect(0, 662, W, 6, "#d9bd8d");
  // Sunbeam slanting in from the left
  poly([[0, 90], [330, 0], [760, 690], [300, 690]], "#fff3cf", 0.35);
  // Window, top-left
  rect(70, 70, 240, 300, "#a8d8e8");
  rect(70, 70, 240, 300, "#ffffff", 0.12);
  ellipse(140, 140, 42, 42, "#ffd94d");
  ellipse(240, 180, 58, 26, "#ffffff", 0.9); ellipse(205, 195, 44, 20, "#ffffff", 0.9);
  rect(58, 58, 264, 16, "#8a5a33"); rect(58, 366, 264, 16, "#8a5a33");
  rect(58, 58, 16, 324, "#8a5a33"); rect(306, 58, 16, 324, "#8a5a33");
  rect(182, 58, 14, 324, "#8a5a33"); rect(58, 212, 264, 14, "#8a5a33");
  // A picture frame hanging crooked — collateral damage
  const fx = 800, fy = 210, rot = 0.16, cr = Math.cos(rot), sr = Math.sin(rot);
  const fp = (x, y) => [fx + x * cr - y * sr, fy + x * sr + y * cr];
  poly([fp(-120, -95), fp(120, -95), fp(120, 95), fp(-120, 95)], "#8a5a33");
  poly([fp(-102, -77), fp(102, -77), fp(102, 77), fp(-102, 77)], "#fdf6e3");
  ellipse(fx - 40, fy - 25, 30, 30, "#f2b04e", 1, rot);
  poly([fp(-102, 77), fp(-30, 0), fp(25, 45), fp(65, 5), fp(102, 77)], "#7fb069");
  // Rug
  ellipse(512, 872, 452, 138, "#c8553d");
  ellipse(512, 872, 408, 116, "#e07a5f");
  ellipse(512, 872, 352, 94, "#f2cc8f");
  ellipse(512, 872, 300, 74, "#e07a5f", 0.55);
}
function soilAndPot() {
  // Soil spill: overlapping mounds from the pot mouth toward the cat
  ellipse(660, 902, 165, 50, "#4a3220");
  ellipse(590, 912, 110, 38, "#5a3d26");
  ellipse(700, 862, 95, 34, "#54381f");
  ellipse(620, 868, 80, 26, "#66452a");
  for (let i = 0; i < 130; i++) { // scattered crumbs
    const x = 470 + rnd() * 420, y = 828 + rnd() * 118;
    const d = ((x - 640) / 250) ** 2 + ((y - 884) / 66) ** 2;
    if (d < 1.5) ellipse(x, y, 3 + rnd() * 7, 2 + rnd() * 4, rnd() > 0.5 ? "#3d2917" : "#6e4c2c", 0.9);
  }
  // The overturned terracotta pot, mouth facing the cat
  poly([[668, 716], [858, 738], [842, 868], [668, 884]], "#c65f3d");
  poly([[668, 716], [858, 738], [852, 792], [668, 786]], "#d97a52");       // lit top
  poly([[668, 846], [846, 838], [842, 868], [668, 884]], "#a84e30");       // shade
  ellipse(852, 803, 26, 66, "#b5563a", 1, 0.06);                           // base
  ellipse(850, 803, 16, 50, "#c96a48", 1, 0.06);
  ellipse(848, 803, 7, 30, "#d97a52", 1, 0.06);
  ellipse(668, 800, 42, 88, "#d97a52", 1, -0.05);                          // rim
  ellipse(662, 800, 30, 72, "#3d2917", 1, -0.05);                          // soil inside
  ellipse(650, 782, 18, 34, "#54381f", 1, -0.2);
  strokePath([[668, 716], [858, 738]], 7, INK, 0.35);
  strokePath([[668, 884], [842, 868]], 7, INK, 0.35);
  // Broken shard
  poly([[520, 928], [585, 916], [562, 950]], "#c65f3d");
  poly([[520, 928], [585, 916], [572, 932]], "#d97a52");
  // The plant, sprawled out of the pot in undignified defeat
  strokePath(bez([655, 800], [590, 760], [545, 745], [500, 762]), 9, "#4e7a3a");
  strokePath(bez([655, 820], [600, 830], [560, 812], [528, 782]), 8, "#4e7a3a");
  const leaves = [
    [540, 736, 52, 20, -0.5], [576, 706, 46, 18, -1.0], [604, 738, 44, 17, -0.25],
    [560, 788, 46, 18, 0.45], [600, 786, 40, 16, 0.15], [632, 722, 40, 16, -0.7],
    [536, 826, 40, 15, 0.9], [618, 824, 36, 14, 0.5],
  ];
  for (const [x, y, rx, ry, r] of leaves) {
    ellipse(x, y, rx, ry, "#5d9247", 1, r);
    ellipse(x, y - 3, rx * 0.72, ry * 0.55, "#7fb069", 1, r);
  }
  // One brave pink flower, face-down in the dirt
  for (let i = 0; i < 5; i++) {
    const t = (i / 5) * Math.PI * 2;
    ellipse(616 + Math.cos(t) * 20, 878 + Math.sin(t) * 15, 17, 12, "#ef8fb5", 1, t);
  }
  ellipse(616, 878, 11, 9, "#ffd94d");
}
function pawPrints() {
  // Muddy paw prints: from the crime scene straight to the suspect.
  const trail = [[792, 922, 0.9], [724, 946, 1.1], [652, 932, 1.3], [596, 952, 1.5]];
  for (const [x, y, r] of trail) {
    ellipse(x, y, 15, 12, "#4a3220", 0.85, r);
    for (let i = -1; i <= 1; i++) ellipse(x + i * 15, y - 17, 6, 8, "#4a3220", 0.85, r + i * 0.3);
  }
}
function cat() {
  const cx = 348;
  ellipse(cx + 10, 916, 215, 40, "#000000", 0.16);                 // shadow
  // Tail curling around the front, tip flicking with pride
  strokePath(bez([cx + 150, 830], [cx + 265, 880], [cx + 250, 945], [cx + 120, 948]), 46, "#e8892e");
  strokePath(bez([cx + 120, 948], [cx + 40, 950], [cx - 30, 940], [cx - 78, 918]), 42, "#f09a3e");
  for (const [x, y] of [[cx + 205, 905], [cx + 168, 936], [cx + 60, 948], [cx - 28, 936]])
    capsule(x, y - 18, x + 6, y + 18, 13, "#c96a1e", 0.8);
  ellipse(cx - 84, 914, 26, 20, "#fdf0dc", 1, -0.4);               // cream tail tip
  // Haunches and proud upright body
  ellipse(cx - 128, 822, 88, 104, "#e8892e", 1, 0.25);
  ellipse(cx + 128, 822, 88, 104, "#e8892e", 1, -0.25);
  ellipse(cx, 668, 168, 224, "#f09a3e");
  ellipse(cx, 700, 104, 168, "#fdf0dc");                           // cream chest/belly
  ellipseOutline(cx, 668, 168, 224, 7, INK, 0.28, 0, Math.PI * 0.62, Math.PI * 1.38);
  ellipseOutline(cx, 668, 168, 224, 7, INK, 0.28, 0, -Math.PI * 0.38, Math.PI * 0.38);
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++)              // flank stripes
    strokePath(bez([cx + s * 158, 596 + i * 62], [cx + s * 118, 612 + i * 62], [cx + s * 108, 636 + i * 62], [cx + s * 140, 656 + i * 62]), 14, "#d97c26", 0.85);
  // Front legs planted neatly together — the posture of innocence
  capsule(cx - 46, 726, cx - 46, 884, 58, "#f09a3e");
  capsule(cx + 46, 726, cx + 46, 884, 58, "#f09a3e");
  capsule(cx, 740, cx, 884, 7, INK, 0.3);
  ellipse(cx - 48, 898, 44, 24, "#fdf0dc");                        // paws
  ellipse(cx + 48, 898, 44, 24, "#fdf0dc");
  for (const s of [-1, 1]) for (const o of [-15, 0, 15])
    capsule(cx + s * 48 + o, 888, cx + s * 48 + o, 904, 5, INK, 0.45);
  ellipse(cx + 62, 906, 17, 10, "#5a3d26", 0.9, 0.3);              // soil on one paw!
  ellipse(cx + 38, 914, 10, 6, "#4a3220", 0.9, -0.2);
  // Ears, tall and unbothered
  poly([[cx - 128, 372], [cx - 148, 218], [cx - 38, 292]], "#f09a3e");
  poly([[cx + 128, 372], [cx + 148, 218], [cx + 38, 292]], "#f09a3e");
  poly([[cx - 112, 344], [cx - 124, 252], [cx - 58, 300]], "#f6b8c1");
  poly([[cx + 112, 344], [cx + 124, 252], [cx + 58, 300]], "#f6b8c1");
  strokePath([[cx - 148, 218], [cx - 128, 372]], 7, INK, 0.3);
  strokePath([[cx + 148, 218], [cx + 128, 372]], 7, INK, 0.3);
  // Big serene head, chin held high
  ellipse(cx, 398, 156, 138, "#f5a54a");
  ellipse(cx - 92, 462, 62, 46, "#f5a54a"); ellipse(cx + 92, 462, 62, 46, "#f5a54a"); // cheeks
  ellipseOutline(cx, 398, 156, 138, 7, INK, 0.25, 0, Math.PI * 0.55, Math.PI * 1.45);
  ellipseOutline(cx, 398, 156, 138, 7, INK, 0.25, 0, -Math.PI * 0.45, Math.PI * 0.45);
  for (const o of [-46, 0, 46]) capsule(cx + o, 272, cx + o * 0.8, 318, 15, "#d97c26", 0.9); // forehead stripes
  for (const s of [-1, 1]) for (let i = 0; i < 2; i++)
    capsule(cx + s * 138, 420 + i * 40, cx + s * 102, 432 + i * 40, 12, "#d97c26", 0.8);
  ellipse(cx, 474, 74, 50, "#fdf0dc");                             // muzzle
  ellipse(cx - 108, 452, 30, 17, "#f6a5a5", 0.55);                 // blush
  ellipse(cx + 108, 452, 30, 17, "#f6a5a5", 0.55);
  // Closed, blissfully innocent eyes
  for (const s of [-1, 1])
    strokePath(bez([cx + s * 38, 404], [cx + s * 62, 380], [cx + s * 94, 380], [cx + s * 116, 404]), 11, INK);
  // Raised brows: "who, me?"
  for (const s of [-1, 1])
    strokePath(bez([cx + s * 52, 352], [cx + s * 76, 338], [cx + s * 100, 338], [cx + s * 118, 350]), 7, "#c96a1e", 0.85);
  poly([[cx - 17, 446], [cx + 17, 446], [cx, 466]], "#e56b8c");     // nose
  // Small smug smile
  strokePath(bez([cx, 466], [cx - 4, 484], [cx - 26, 490], [cx - 40, 478]), 8, INK);
  strokePath(bez([cx, 466], [cx + 4, 484], [cx + 26, 490], [cx + 40, 478]), 8, INK);
  // Whiskers, fanned with dignity
  for (const s of [-1, 1]) for (let i = 0; i < 3; i++)
    strokePath(bez([cx + s * 62, 456 + i * 14], [cx + s * 130, 446 + i * 18], [cx + s * 180, 440 + i * 24], [cx + s * 214, 436 + i * 30]), 5, "#ffffff", 0.9);
  // A leaf stuck on the head. Evidence. She has not noticed.
  ellipse(cx + 58, 252, 46, 18, "#5d9247", 1, -0.55);
  ellipse(cx + 58, 248, 34, 12, "#7fb069", 1, -0.55);
  capsule(cx + 26, 268, cx + 88, 236, 5, "#4e7a3a");
}
// ---- PNG output ----------------------------------------------------------
const CRC_TABLE = (() => {
  const t = new Int32Array(256);
  for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c; }
  return t;
})();
function crc32(data) {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0); out.write(type, 4, "ascii");
  data.copy(out, 8); out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}
function encodePng() {
  const raw = Buffer.alloc(H * (1 + W * 3));
  for (let y = 0; y < H; y++) {
    let p = y * (1 + W * 3); raw[p++] = 0;
    for (let x = 0; x < W; x++) {
      let r = 0, g = 0, b = 0;
      for (let dy = 0; dy < SS; dy++) for (let dx = 0; dx < SS; dx++) {
        const i = ((y * SS + dy) * RW + x * SS + dx) * 3;
        r += buf[i]; g += buf[i + 1]; b += buf[i + 2];
      }
      const n = SS * SS;
      raw[p++] = Math.round(r / n); raw[p++] = Math.round(g / n); raw[p++] = Math.round(b / n);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
  ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw, { level: 9 })),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}
room(); soilAndPot(); pawPrints(); cat();
const here = dirname(fileURLToPath(import.meta.url));
const outDir = process.env.MAKEFUN_OUTPUT_DIR || join(here, "output");
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "entry.png");
writeFileSync(outPath, encodePng());
chmodSync(outPath, 0o644);
console.log("wrote", outPath);
