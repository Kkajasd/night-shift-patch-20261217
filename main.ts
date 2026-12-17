// Night Shift Operator: a 1024x1024 retro-futuristic mission patch PNG.
// Pure Node stdlib: a tiny supersampling rasterizer (ellipses, polygons,
// capsules, rounded rects, arcs, block-letter glyphs on a curve) plus a
// PNG encoder over zlib. Original design: a cream-domed robot operator
// in a headset and flight jacket, crescent moon and orbit swoosh behind,
// arched NIGHT SHIFT / OPERATOR lettering on the patch band, drawn bold
// enough to read at sleeve-patch size.
import { mkdirSync, writeFileSync } from "node:fs";
import { deflateSync } from "node:zlib";

const SS = 2; // supersample factor
const W = 1024 * SS;
const buf = new Uint8Array(W * W * 3);

type RGB = [number, number, number];
const C = {
  space: [7, 13, 36] as RGB,
  navy: [20, 32, 74] as RGB,
  sky: [24, 38, 92] as RGB,
  visor: [13, 22, 54] as RGB,
  cream: [244, 232, 200] as RGB,
  creamShade: [222, 204, 164] as RGB,
  orange: [232, 106, 42] as RGB,
  orangeDark: [199, 91, 46] as RGB,
  mustard: [242, 179, 61] as RGB,
  amber: [255, 196, 64] as RGB,
  teal: [31, 122, 122] as RGB,
  tealDark: [23, 94, 104] as RGB,
  blue: [42, 77, 143] as RGB,
  red: [214, 64, 64] as RGB,
  ink: [10, 16, 40] as RGB,
  white: [255, 255, 255] as RGB,
};

let clip: { x: number; y: number; r: number } | null = null;

function px(x: number, y: number, c: RGB) {
  if (x < 0 || y < 0 || x >= W || y >= W) return;
  if (clip) {
    const dx = x / SS - clip.x, dy = y / SS - clip.y;
    if (dx * dx + dy * dy > clip.r * clip.r) return;
  }
  const i = (y * W + x) * 3;
  buf[i] = c[0]; buf[i + 1] = c[1]; buf[i + 2] = c[2];
}

function rect(x0: number, y0: number, x1: number, y1: number, c: RGB) {
  for (let y = Math.floor(y0 * SS); y < y1 * SS; y++)
    for (let x = Math.floor(x0 * SS); x < x1 * SS; x++) px(x, y, c);
}

function ellipse(cx: number, cy: number, rx: number, ry: number, c: RGB, rot = 0) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const R = Math.max(rx, ry) + 2;
  for (let y = Math.floor((cy - R) * SS); y < (cy + R) * SS; y++)
    for (let x = Math.floor((cx - R) * SS); x < (cx + R) * SS; x++) {
      const dx = x / SS - cx, dy = y / SS - cy;
      const u = (dx * cos + dy * sin) / rx, v = (-dx * sin + dy * cos) / ry;
      if (u * u + v * v <= 1) px(x, y, c);
    }
}

function rrect(x0: number, y0: number, x1: number, y1: number, r: number, c: RGB) {
  for (let y = Math.floor(y0 * SS); y < y1 * SS; y++)
    for (let x = Math.floor(x0 * SS); x < x1 * SS; x++) {
      const xx = x / SS, yy = y / SS;
      const qx = Math.max(x0 + r - xx, xx - (x1 - r), 0);
      const qy = Math.max(y0 + r - yy, yy - (y1 - r), 0);
      if (qx * qx + qy * qy <= r * r) px(x, y, c);
    }
}

function poly(pts: [number, number][], c: RGB) {
  const ys = pts.map((p) => p[1]);
  const y0 = Math.floor(Math.min(...ys)), y1 = Math.ceil(Math.max(...ys));
  for (let y = y0 * SS; y < y1 * SS; y++) {
    const yy = y / SS;
    const xs: number[] = [];
    for (let i = 0; i < pts.length; i++) {
      const [ax, ay] = pts[i], [bx, by] = pts[(i + 1) % pts.length];
      if ((ay <= yy && by > yy) || (by <= yy && ay > yy))
        xs.push(ax + ((yy - ay) / (by - ay)) * (bx - ax));
    }
    xs.sort((a, b) => a - b);
    for (let i = 0; i + 1 < xs.length; i += 2)
      for (let x = Math.floor(xs[i] * SS); x < xs[i + 1] * SS; x++) px(x, y, c);
  }
}

function capsule(x0: number, y0: number, x1: number, y1: number, r: number, c: RGB) {
  const steps = Math.max(1, Math.ceil(Math.hypot(x1 - x0, y1 - y0) * SS));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    ellipse(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r, r, c);
  }
}

// thick arc: centre, radii, angle range in radians, stroke radius, tilt
function arc(cx: number, cy: number, rx: number, ry: number,
             a0: number, a1: number, r: number, c: RGB, rot = 0) {
  const cos = Math.cos(rot), sin = Math.sin(rot);
  const steps = Math.max(8, Math.ceil(Math.abs(a1 - a0) * Math.max(rx, ry) * SS));
  for (let i = 0; i <= steps; i++) {
    const a = a0 + ((a1 - a0) * i) / steps;
    const lx = rx * Math.cos(a), ly = ry * Math.sin(a);
    ellipse(cx + lx * cos - ly * sin, cy + lx * sin + ly * cos, r, r, c);
  }
}

// four-point sparkle star
function sparkle(cx: number, cy: number, r: number, c: RGB) {
  const w = r * 0.22;
  poly([[cx, cy - r], [cx + w, cy - w], [cx + r, cy], [cx + w, cy + w],
        [cx, cy + r], [cx - w, cy + w], [cx - r, cy], [cx - w, cy - w]], c);
}

// crescent moon opening to the left: outer disc minus an offset disc,
// built as one polygon from the two circle intersections
function crescent(ox: number, oy: number, orad: number,
                  ix: number, iy: number, irad: number, c: RGB) {
  const dx = ix - ox, dy = iy - oy, d = Math.hypot(dx, dy);
  const a = (orad * orad - irad * irad + d * d) / (2 * d);
  const h = Math.sqrt(Math.max(0, orad * orad - a * a));
  const mx = ox + (a * dx) / d, my = oy + (a * dy) / d;
  const p1: [number, number] = [mx - (h * dy) / d, my + (h * dx) / d];
  const p2: [number, number] = [mx + (h * dy) / d, my - (h * dx) / d];
  const pts: [number, number][] = [];
  // signed sweep from start to end that passes through angle 0
  // (the rightmost point), keeping the endpoints in order
  const sweep = (start: number, end: number) => {
    const ccw = ((end - start) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    const through = ((0 - start) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    return through <= ccw ? ccw : ccw - Math.PI * 2;
  };
  // outer arc p1 -> p2 around the right side
  const a0 = Math.atan2(p1[1] - oy, p1[0] - ox);
  const aSweep = sweep(a0, Math.atan2(p2[1] - oy, p2[0] - ox));
  for (let i = 0; i <= 48; i++) {
    const t = a0 + (aSweep * i) / 48;
    pts.push([ox + orad * Math.cos(t), oy + orad * Math.sin(t)]);
  }
  // inner arc p2 -> p1 bulging right into the disc
  const b0 = Math.atan2(p2[1] - iy, p2[0] - ix);
  const bSweep = sweep(b0, Math.atan2(p1[1] - iy, p1[0] - ix));
  for (let i = 1; i < 48; i++) {
    const t = b0 + (bSweep * i) / 48;
    pts.push([ix + irad * Math.cos(t), iy + irad * Math.sin(t)]);
  }
  poly(pts, c);
}

// ---- 5x7 block-letter font ----
const FONT: Record<string, string[]> = {
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01111"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  "0": ["01110", "10001", "10011", "10101", "11001", "10001", "01110"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
  "-": ["00000", "00000", "00000", "01110", "00000", "00000", "00000"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

// one glyph centred at (cx,cy); u = right vector, v = down vector
function glyph(ch: string, cx: number, cy: number,
               ux: number, uy: number, vx: number, vy: number,
               cell: number, c: RGB) {
  const rows = FONT[ch];
  if (!rows) return;
  const half = cell * 0.46;
  for (let row = 0; row < 7; row++)
    for (let col = 0; col < 5; col++) {
      if (rows[row][col] !== "1") continue;
      const gx = cx + ux * (col - 2) * cell + vx * (row - 3) * cell;
      const gy = cy + uy * (col - 2) * cell + vy * (row - 3) * cell;
      poly([
        [gx - ux * half - vx * half, gy - uy * half - vy * half],
        [gx + ux * half - vx * half, gy + uy * half - vy * half],
        [gx + ux * half + vx * half, gy + uy * half + vy * half],
        [gx - ux * half + vx * half, gy - uy * half + vy * half],
      ], c);
    }
}

// straight centred text
function text(s: string, cx: number, cy: number, cell: number, c: RGB) {
  const advance = cell * 6.2;
  const x0 = cx - (advance * (s.length - 1)) / 2;
  for (let i = 0; i < s.length; i++)
    glyph(s[i], x0 + advance * i, cy, 1, 0, 0, 1, cell, c);
}

// arched patch-band text; top=true letters stand on the inner edge,
// top=false letters hang from the inner edge (classic patch layout)
function arcText(s: string, cx: number, cy: number, radius: number,
                 cell: number, c: RGB, top: boolean) {
  const step = (cell * 6.2) / radius;
  const mid = top ? -Math.PI / 2 : Math.PI / 2;
  for (let i = 0; i < s.length; i++) {
    const off = (i - (s.length - 1) / 2) * step;
    const a = top ? mid + off : mid - off;
    const gx = cx + radius * Math.cos(a), gy = cy + radius * Math.sin(a);
    if (top) {
      // right = tangent, down = toward centre
      glyph(s[i], gx, gy, -Math.sin(a), Math.cos(a),
            -Math.cos(a), -Math.sin(a), cell, c);
    } else {
      // right = reverse tangent, down = away from centre
      glyph(s[i], gx, gy, Math.sin(a), -Math.cos(a),
            Math.cos(a), Math.sin(a), cell, c);
    }
  }
}

// ================= scene =================
// deep-space ground with a scatter of faint stars
rect(0, 0, 1024, 1024, C.space);
const bgStars: [number, number, number][] = [
  [70, 90, 3], [150, 40, 2], [900, 70, 3], [960, 180, 2], [60, 300, 2],
  [970, 760, 3], [80, 880, 3], [190, 965, 2], [860, 950, 2], [40, 620, 2],
  [985, 450, 2], [300, 30, 2], [720, 35, 3], [520, 22, 2],
];
for (const [x, y, r] of bgStars) ellipse(x, y, r, r, C.creamShade);
sparkle(96, 140, 20, C.mustard);
sparkle(932, 880, 22, C.mustard);
sparkle(940, 120, 14, C.cream);

// ---- the patch itself ----
ellipse(512, 512, 470, 470, C.cream);            // merrowed edge
// dashed stitching just inside the edge
for (let i = 0; i < 72; i++) {
  const a = (i / 72) * Math.PI * 2;
  arc(512, 512, 452, 452, a, a + 0.045, 4, C.navy);
}
ellipse(512, 512, 438, 438, C.orange);           // thin orange rule
ellipse(512, 512, 428, 428, C.navy);             // lettering band
ellipse(512, 512, 338, 338, C.orange);           // inner rule
ellipse(512, 512, 326, 326, C.sky);              // inner field

// band lettering + side sparkles
arcText("NIGHT SHIFT", 512, 512, 383, 10, C.cream, true);
arcText("OPERATOR", 512, 512, 383, 10, C.cream, false);
sparkle(129, 512, 34, C.orange);
sparkle(895, 512, 34, C.orange);
ellipse(129, 512, 7, 7, C.cream);
ellipse(895, 512, 7, 7, C.cream);
sparkle(219, 758, 18, C.mustard);
sparkle(805, 758, 18, C.mustard);

// ---- inner scene, clipped to the field ----
clip = { x: 512, y: 512, r: 326 };

// retro screen-print arcs behind the operator
arc(512, 512, 292, 292, Math.PI, Math.PI * 2, 11, C.orangeDark);
arc(512, 512, 262, 262, Math.PI, Math.PI * 2, 11, C.teal);
arc(512, 512, 232, 232, Math.PI, Math.PI * 2, 11, C.blue);

// stars in the field
const fieldStars: [number, number, number][] = [
  [268, 330, 4], [330, 258, 3], [430, 232, 3], [610, 238, 4], [772, 470, 3],
  [252, 470, 3], [300, 560, 3], [742, 590, 3], [560, 206, 3], [382, 300, 3],
];
for (const [x, y, r] of fieldStars) ellipse(x, y, r, r, C.cream);
sparkle(300, 400, 22, C.cream);
sparkle(786, 624, 16, C.mustard);

// crescent moon, upper right, inside the field
crescent(672, 330, 68, 638, 316, 57, C.mustard);
ellipse(716, 306, 7, 7, C.orangeDark);
ellipse(720, 356, 5, 5, C.orangeDark);

// orbit swoosh behind the operator
arc(512, 512, 305, 108, 0, Math.PI * 2, 5, C.cream, -0.32);

// ---- flight jacket / shoulders ----
poly([[307, 850], [336, 692], [398, 630], [626, 630], [688, 692], [717, 850]],
     C.orange);
poly([[307, 850], [336, 692], [398, 630], [440, 630], [420, 850]], C.orangeDark);
poly([[717, 850], [688, 692], [626, 630], [584, 630], [604, 850]], C.orangeDark);
// shoulder stripes
capsule(352, 676, 424, 648, 9, C.cream);
capsule(672, 676, 600, 648, 9, C.cream);
// collar V and shirt
poly([[438, 626], [586, 626], [512, 730]], C.navy);
poly([[466, 626], [558, 626], [512, 694]], C.teal);
// zipper
capsule(512, 730, 512, 796, 5, C.navy);
// chest gauge panel (left)
rrect(366, 700, 480, 784, 14, C.navy);
ellipse(423, 742, 30, 30, C.cream);
capsule(423, 742, 441, 724, 5, C.red);
ellipse(423, 742, 6, 6, C.navy);
ellipse(390, 742, 4, 4, C.teal);
ellipse(456, 742, 4, 4, C.teal);
// name tag (right)
rrect(544, 706, 658, 748, 10, C.cream);
text("OP-03", 601, 727, 3.6, C.navy);
// buttons under the tag
ellipse(566, 770, 9, 9, C.teal);
ellipse(601, 770, 9, 9, C.mustard);
ellipse(636, 770, 9, 9, C.red);

// ---- neck ring ----
rrect(468, 584, 556, 646, 16, C.tealDark);
rect(468, 606, 556, 618, C.teal);

// ---- headset ear cups (behind dome edges) ----
rrect(326, 436, 382, 564, 26, C.orangeDark);
rrect(642, 436, 698, 564, 26, C.orangeDark);
ellipse(354, 500, 16, 26, C.teal);
ellipse(670, 500, 16, 26, C.teal);

// ---- dome head ----
ellipse(512, 462, 158, 148, C.cream);
ellipse(512, 462, 158, 148, C.cream); // keep dome solid over ear-cup tops
// headband over the dome
arc(512, 466, 166, 156, Math.PI * 1.04, Math.PI * 1.96, 13, C.orangeDark);
// antenna + beacon
capsule(424, 348, 374, 268, 7, C.cream);
ellipse(424, 352, 14, 14, C.teal);
ellipse(368, 258, 17, 17, C.red);
ellipse(362, 252, 6, 6, C.white);
sparkle(368, 258, 34, C.red);
ellipse(368, 258, 13, 13, C.red);
ellipse(363, 253, 5, 5, C.white);

// ---- visor face ----
rrect(392, 404, 632, 568, 64, C.visor);
arc(512, 486, 104, 78, Math.PI * 1.12, Math.PI * 1.45, 7, C.blue);
// alert amber eyes, glancing up toward the moon
ellipse(458, 480, 25, 29, C.amber);
ellipse(566, 480, 25, 29, C.amber);
ellipse(466, 470, 10, 12, C.ink);
ellipse(574, 470, 10, 12, C.ink);
ellipse(462, 464, 4, 5, C.white);
ellipse(570, 464, 4, 5, C.white);
// tired-but-awake under-eye arcs
arc(458, 500, 24, 14, Math.PI * 0.15, Math.PI * 0.85, 4, C.teal);
arc(566, 500, 24, 14, Math.PI * 0.15, Math.PI * 0.85, 4, C.teal);
// cheek lights
ellipse(426, 532, 12, 9, C.orange);
ellipse(598, 532, 12, 9, C.orange);
// speaker-grille mouth
for (const gx of [484, 502, 520, 538])
  capsule(gx, 524, gx, 546, 4.5, C.cream);

// ---- mic boom from the right ear cup ----
capsule(672, 552, 640, 592, 10, C.cream);
capsule(640, 592, 596, 600, 10, C.cream);
capsule(672, 552, 640, 592, 6, C.navy);
capsule(640, 592, 596, 600, 6, C.navy);
ellipse(588, 601, 14, 14, C.red);
ellipse(583, 596, 5, 5, C.white);

// ---- orbit swoosh, front pass over the jacket ----
arc(512, 512, 305, 108, Math.PI * 0.28, Math.PI * 0.72, 5, C.cream, -0.32);
// little satellite riding the orbit, upper right
rrect(740, 424, 772, 452, 6, C.cream);
rrect(708, 430, 738, 446, 4, C.teal);
rrect(774, 430, 804, 446, 4, C.teal);
ellipse(756, 438, 6, 6, C.red);

// ---- console desk along the bottom of the field ----
rect(186, 786, 838, 850, C.navy);
rect(186, 786, 838, 794, C.teal);
const lights: [number, RGB][] = [
  [404, C.amber], [620, C.teal],
];
for (const [x, c] of lights) ellipse(x, 814, 9, 9, c);
text("03:00", 512, 814, 4.8, C.cream);

clip = null;

// ---- downsample + PNG encode ----
const raw = Buffer.alloc(1024 * (1 + 1024 * 3));
for (let y = 0; y < 1024; y++) {
  raw[y * (1 + 3072)] = 0;
  for (let x = 0; x < 1024; x++) {
    for (let ch = 0; ch < 3; ch++) {
      let s = 0;
      for (let dy = 0; dy < SS; dy++)
        for (let dx = 0; dx < SS; dx++)
          s += buf[((y * SS + dy) * W + x * SS + dx) * 3 + ch];
      raw[y * (1 + 3072) + 1 + x * 3 + ch] = Math.round(s / (SS * SS));
    }
  }
}

const crcTable = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
function crc32(b: Buffer): number {
  let c = -1;
  for (const byte of b) c = crcTable[(c ^ byte) & 0xff] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4); crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(1024, 0); ihdr.writeUInt32BE(1024, 4);
ihdr[8] = 8; ihdr[9] = 2; // 8-bit RGB
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  chunk("IHDR", ihdr),
  chunk("IDAT", deflateSync(raw, { level: 9 })),
  chunk("IEND", Buffer.alloc(0)),
]);

mkdirSync("/output", { recursive: true });
writeFileSync("/output/entry.png", png);
console.log(`wrote /output/entry.png ${png.length} bytes`);
