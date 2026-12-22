#!/usr/bin/env node
/**
 * Fetches the park's section of NRCan's 1 m LiDAR terrain model (HRDEM, ON-Georgian_Bay_2022)
 * and writes a regular lat/lon grid of ground heights (metres above sea level, CGVD2013).
 *
 *   node evals/tracking/build_terrain.mjs [outDir]     # default: data/dem (gitignored)
 *
 * Reads only the 2 m overview tiles that cover the park (~43 MB) out of the ~20 GB file, using HTTP
 * range requests. Contains information licensed under the Open Government Licence – Canada.
 */
import { Buffer } from 'node:buffer';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const URL_DTM =
  'https://canelevation-dem.s3.ca-central-1.amazonaws.com/hrdem-lidar/ON-Georgian_Bay_2022-1m-dtm.tif';
const OVERVIEW_METERS = 2;
const BOUNDS = { south: 44.503, north: 44.543, west: -80.402, east: -80.322 };
const STEP = { lat: 0.0000225, lon: 0.0000315 }; // ~2.5 m
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const outDir = process.argv[2] ?? path.join(root, 'data/dem');

async function range(offset, length) {
  for (let attempt = 0; ; attempt++) {
    try {
      const r = await fetch(URL_DTM, { headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
      if (r.status !== 206) throw new Error(`HTTP ${r.status}`);
      return Buffer.from(await r.arrayBuffer());
    } catch (e) {
      if (attempt >= 3) throw e;
    }
  }
}

// EPSG:3979 (NAD83(CSRS) / Canada Atlas Lambert). NAD83/WGS84 differ by ~1.5 m here: negligible.
const project = (() => {
  const a = 6378137, f = 1 / 298.257222101, e = Math.sqrt(2 * f - f * f), rad = Math.PI / 180;
  const m = (p) => Math.cos(p) / Math.sqrt(1 - (e * Math.sin(p)) ** 2);
  const t = (p) =>
    Math.tan(Math.PI / 4 - p / 2) / ((1 - e * Math.sin(p)) / (1 + e * Math.sin(p))) ** (e / 2);
  const p1 = 49 * rad, p2 = 77 * rad;
  const n = (Math.log(m(p1)) - Math.log(m(p2))) / (Math.log(t(p1)) - Math.log(t(p2)));
  const F = m(p1) / (n * t(p1) ** n);
  const rho = (p) => a * F * t(p) ** n;
  const rho0 = rho(p1);
  return (lat, lon) => {
    const th = n * (lon + 95) * rad, r = rho(lat * rad);
    return [r * Math.sin(th), rho0 - r * Math.cos(th)];
  };
})();

const SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 12: 8, 13: 4, 16: 8 };
async function* readIfds() {
  const head = await range(0, 16);
  if (head.toString('latin1', 0, 2) !== 'II' || head.readUInt16LE(2) !== 43) throw new Error('Expected BigTIFF');
  let off = Number(head.readBigUInt64LE(8));
  while (off) {
    const b = await range(off, 8192);
    const count = Number(b.readBigUInt64LE(0));
    const tags = {};
    for (let i = 0; i < count; i++) {
      const p = 8 + i * 20;
      const type = b.readUInt16LE(p + 2), n = Number(b.readBigUInt64LE(p + 4)), bytes = n * SIZE[type];
      tags[b.readUInt16LE(p)] =
        bytes <= 8
          ? { type, n, inline: Buffer.from(b.subarray(p + 12, p + 12 + bytes)) }
          : { type, n, offset: Number(b.readBigUInt64LE(p + 12)) };
    }
    yield tags;
    off = Number(b.readBigUInt64LE(8 + count * 20));
  }
}
async function values(tag, start = 0, n = tag.n) {
  const s = SIZE[tag.type];
  const b = tag.inline ? tag.inline.subarray(start * s, (start + n) * s) : await range(tag.offset + start * s, n * s);
  const read = { 3: 'readUInt16LE', 4: 'readUInt32LE', 12: 'readDoubleLE', 16: 'readBigUInt64LE' }[tag.type];
  return Array.from({ length: n }, (_, i) => Number(b[read](i * s)));
}

function lzwDecode(src, outLength) {
  const out = Buffer.alloc(outLength);
  const start = new Uint32Array(4097), len = new Uint32Array(4097); // each table entry is a slice of `out`
  let o = 0, bits = 0, acc = 0, width = 9, next = 258, prev = -1, p = 0;
  while (o < outLength) {
    while (bits < width) { acc = ((acc << 8) | src[p++]) >>> 0; bits += 8; }
    const code = (acc >>> (bits - width)) & ((1 << width) - 1);
    bits -= width;
    acc &= (1 << bits) - 1;
    if (code === 256) { width = 9; next = 258; prev = -1; continue; }
    if (code === 257) break;
    const at = o;
    if (code < 256) out[o++] = code;
    else {
      for (let i = 0, s = start[code], l = len[code]; i < l; i++) out[o++] = out[s + i];
    }
    if (prev >= 0 && next < 4096) next++;
    // The entry created by the *following* code is this string plus one byte, which lands right after it.
    start[next] = at;
    len[next] = o - at + 1;
    prev = code;
    if (next >= (1 << width) - 1 && width < 12) width++;
  }
  return out;
}

async function pool(items, size, fn) {
  const queue = [...items];
  await Promise.all(Array.from({ length: size }, async () => { while (queue.length) await fn(queue.shift()); }));
}

let first, ifd;
for await (const tags of readIfds()) {
  const width = (await values(tags[256]))[0];
  if (!first) {
    const [px] = await values(tags[33550]);
    const tie = await values(tags[33922]);
    first = { width, px, ox: tie[3], oy: tie[4] };
  }
  if (Math.round(first.width / width) === OVERVIEW_METERS) { ifd = { tags, width }; break; }
}
const [tile] = await values(ifd.tags[322]);
const g = first.px * OVERVIEW_METERS;
const across = Math.ceil(ifd.width / tile);
const pixel = (lat, lon) => {
  const [x, y] = project(lat, lon);
  return [(x - first.ox) / g - 0.5, (first.oy - y) / g - 0.5];
};
let c0 = Infinity, c1 = -1, r0 = Infinity, r1 = -1;
for (let i = 0; i <= 20; i++) for (let j = 0; j <= 20; j++) {
  const [c, r] = pixel(
    BOUNDS.south + ((BOUNDS.north - BOUNDS.south) * i) / 20,
    BOUNDS.west + ((BOUNDS.east - BOUNDS.west) * j) / 20
  );
  c0 = Math.min(c0, Math.floor((c - 2) / tile)); c1 = Math.max(c1, Math.floor((c + 2) / tile));
  r0 = Math.min(r0, Math.floor((r - 2) / tile)); r1 = Math.max(r1, Math.floor((r + 2) / tile));
}
const wide = (c1 - c0 + 1) * tile;
const raster = new Float32Array(wide * (r1 - r0 + 1) * tile).fill(NaN);
const jobs = [];
for (let r = r0; r <= r1; r++) {
  const offs = await values(ifd.tags[324], r * across + c0, c1 - c0 + 1);
  const lens = await values(ifd.tags[325], r * across + c0, c1 - c0 + 1);
  offs.forEach((off, i) => lens[i] && jobs.push({ r, c: c0 + i, off, n: lens[i] }));
}
console.log(`Fetching ${jobs.length} tiles, ${(jobs.reduce((s, j) => s + j.n, 0) / 1e6).toFixed(1)} MB`);
await pool(jobs, 6, async ({ r, c, off, n }) => {
  const raw = lzwDecode(await range(off, n), tile * tile * 4);
  const px = new Float32Array(raw.buffer, raw.byteOffset, tile * tile);
  for (let y = 0; y < tile; y++)
    raster.set(px.subarray(y * tile, (y + 1) * tile), ((r - r0) * tile + y) * wide + (c - c0) * tile);
});

const rows = Math.round((BOUNDS.north - BOUNDS.south) / STEP.lat) + 1;
const cols = Math.round((BOUNDS.east - BOUNDS.west) / STEP.lon) + 1;
const grid = new Float32Array(rows * cols);
let missing = 0, min = Infinity, max = -Infinity;
for (let i = 0; i < rows; i++) for (let j = 0; j < cols; j++) {
  const [c, r] = pixel(BOUNDS.south + i * STEP.lat, BOUNDS.west + j * STEP.lon);
  const x = c - c0 * tile, y = r - r0 * tile, xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
  const q = [[0, 0], [1, 0], [0, 1], [1, 1]].map(([a, b]) => raster[(yi + b) * wide + xi + a]);
  let v = (q[0] * (1 - fx) + q[1] * fx) * (1 - fy) + (q[2] * (1 - fx) + q[3] * fx) * fy;
  if (q.some((h) => !(h > 0 && h < 1000))) { v = NaN; missing++; } // nodata (open water, beyond coverage)
  else { min = Math.min(min, v); max = Math.max(max, v); }
  grid[i * cols + j] = v;
}
fs.mkdirSync(outDir, { recursive: true });
fs.writeFileSync(path.join(outDir, 'terrain.f32'), Buffer.from(grid.buffer));
fs.writeFileSync(path.join(outDir, 'terrain.json'), JSON.stringify({ ...BOUNDS, latStep: STEP.lat, lonStep: STEP.lon, rows, cols, source: URL_DTM }, null, 2));
console.log(`Wrote ${rows}x${cols} grid to ${outDir}: ${min.toFixed(1)}..${max.toFixed(1)} m, ${missing} missing`);
