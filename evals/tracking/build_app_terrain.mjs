#!/usr/bin/env node
/**
 * Averages the LiDAR grid from build_terrain.mjs down to ~10 m and packs it for the app.
 *   node evals/tracking/build_app_terrain.mjs [demDir]     # writes data/json/park_terrain.json
 */
import fs from 'node:fs';
import path from 'node:path';
import { ROOT, loadTerrain } from './data.mjs';
import { DELTA_ZERO } from './app.mjs';

const BLOCK = 4; // 4 x 2.5 m
const QUANTUM = 0.25; // meters
const LAKE_LEVEL = 176; // Georgian Bay: the only gap in the LiDAR here is open water

const dem = loadTerrain(process.argv[2] ?? path.join(ROOT, 'data/dem'));
const rows = Math.floor((dem.rows - 1) / BLOCK) + 1, cols = Math.floor((dem.cols - 1) / BLOCK) + 1;
const cell = (row, col) => {
  let sum = 0, n = 0;
  for (let i = -BLOCK / 2; i <= BLOCK / 2; i++) for (let j = -BLOCK / 2; j <= BLOCK / 2; j++) {
    const y = row * BLOCK + i, x = col * BLOCK + j;
    if (y < 0 || x < 0 || y >= dem.rows || x >= dem.cols) continue;
    const h = dem.grid[y * dem.cols + x];
    sum += Number.isFinite(h) ? h : LAKE_LEVEL; n++;
  }
  return Math.round(sum / n / QUANTUM);
};
const firstColumn = [], chars = [];
for (let row = 0; row < rows; row++) {
  let prev = cell(row, 0);
  firstColumn.push(prev);
  for (let col = 1; col < cols; col++) {
    const h = cell(row, col), code = h - prev + DELTA_ZERO, shifted = code >= 92 ? code + 1 : code;
    if (shifted < 35 || shifted > 126) throw new Error(`Step of ${(h - prev) * QUANTUM} m does not fit; use a coarser QUANTUM`);
    chars.push(String.fromCharCode(shifted)); prev = h;
  }
}
const out = path.join(ROOT, 'data/json/park_terrain.json');
fs.writeFileSync(out, JSON.stringify({
  source: 'NRCan HRDEM ON-Georgian_Bay_2022. Contains information licensed under the Open Government Licence – Canada.',
  south: dem.south, west: dem.west, latStep: dem.latStep * BLOCK, lonStep: dem.lonStep * BLOCK,
  rows, cols, quantum: QUANTUM, firstColumn, deltas: chars.join(''),
}));
console.log(`${rows}x${cols} cells, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`);
