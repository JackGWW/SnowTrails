#!/usr/bin/env node
/**
 * Scores the app's tracking code (src/services/TrackProcessor.ts) against real distances and climbs.
 *   node evals/tracking/run.mjs [--recordings dir] [--terrain dir] [--details] [--json file]
 * See README.md for what the test sets are.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ROOT, loadRecordings, loadTerrain, loadTrails, mean, median, quantile } from './data.mjs';
import { matchToTrails, measurePath, REF } from './reference.mjs';
import { simulateHikes, restingPhone } from './simulate.mjs';
import { runLegacy } from './legacy.mjs';
import { TrackProcessor, createTerrainLookup } from './app.mjs';

const { values: opt } = parseArgs({ options: {
  recordings: { type: 'string', default: path.join(ROOT, 'data/recordings') },
  terrain: { type: 'string', default: path.join(ROOT, 'data/dem') },
  details: { type: 'boolean', default: false },
  json: { type: 'string' },
} });
const terrain = loadTerrain(opt.terrain), trails = loadTrails();
const appTerrain = createTerrainLookup(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/json/park_terrain.json'))));

const run = (options) => ({ points }) => {
  const p = new TrackProcessor(options);
  let r = { distance: 0, elevationGain: 0 };
  for (const point of points) r = p.process(point);
  return { distance: r.distance, gain: r.elevationGain };
};
const algorithms = {
  'app 2.2.3 (before)': (r) => (r.stored?.gain != null ? r.stored : runLegacy(r.points)),
  'new, terrain': run({ terrainHeightAt: appTerrain }),
  'new, phone altitude only': run({}),
};

const recordings = fs.existsSync(opt.recordings) ? loadRecordings(opt.recordings) : [];
const matched = recordings.filter((r) => r.points.length > 200).flatMap((r) => {
  const line = matchToTrails(r.points, trails);
  if (!line) return [];
  const { distance, gain } = measurePath(line, terrain);
  if (gain < 30 || distance < 500) return [];
  // Imports from other apps carry no accuracy; the old filter never locks without one.
  return [{ ...r, points: r.points.map((p) => ({ ...p, accuracy: p.accuracy ?? 5 })), truth: { distance, gain } }];
});
const app = matched.filter((r) => r.platform !== 'other'), other = matched.filter((r) => r.platform === 'other');
const every2nd = (a, k) => a.filter((_, i) => i % 2 === k);
const sets = {
  'app recordings, tuning half': every2nd(app, 0),
  'app recordings, held-out half': every2nd(app, 1),
  'other-app recordings, tuning half': every2nd(other, 0),
  'other-app recordings, held-out half': every2nd(other, 1),
  'simulated, typical noise': simulateHikes(trails, terrain, { count: 80, seed: 1 }),
  'simulated, harsh noise': simulateHikes(trails, terrain, { count: 80, seed: 2, conditions: 'harsh' }),
};

const results = [];
for (const [set, rows] of Object.entries(sets)) {
  if (!rows.length) continue;
  console.log(`\n${set} (${rows.length})`);
  console.log('                            climb: typical  avg miss  worst 10%   distance: typical  avg miss  worst 10%');
  for (const [name, fn] of Object.entries(algorithms)) {
    const row = { set, name, n: rows.length };
    const out = rows.map(fn);
    for (const key of ['gain', 'distance']) {
      const e = out.map((v, i) => 100 * (v[key] / rows[i].truth[key] - 1)), a = e.map(Math.abs);
      row[key] = { typical: median(e), avg: mean(a), p90: quantile(a, 0.9) };
    }
    results.push(row);
    const c = (m) => `${(m.typical >= 0 ? '+' : '') + m.typical.toFixed(1)}%`.padStart(9) + `${m.avg.toFixed(1)}%`.padStart(10) + `${m.p90.toFixed(1)}%`.padStart(11);
    console.log(`  ${name.padEnd(26)}      ${c(row.gain)}             ${c(row.distance)}`);
  }
}

{
  const N = 20;
  console.log('\n30-minute rest on the trail, simulated (should be 0)');
  const rests = Array.from({ length: N }, (_, seed) => ({ points: restingPhone(trails, terrain, { seed }) }));
  for (const [name, fn] of Object.entries(algorithms)) {
    const v = rests.map(fn);
    console.log(`  ${name.padEnd(26)} +${mean(v.map((r) => r.gain)).toFixed(0)} m climb, +${mean(v.map((r) => r.distance)).toFixed(0)} m distance`);
  }
}

console.log('\nSensitivity of the reference climb to its own settings (median change)');
for (const [smoothMeters, thresholdMeters] of [[4, 2], [15, 2], [8, 1], [8, 3]]) {
  const v = trails.trails.map((t) => [measurePath(t.line, terrain).gain, measurePath(t.line, terrain, { ...REF, smoothMeters, thresholdMeters }).gain]).filter(([a]) => a >= 30);
  console.log(`  smoothing ${smoothMeters} m, threshold ${thresholdMeters} m: ${(100 * median(v.map(([a, b]) => b / a - 1))).toFixed(1)}%`);
}
if (opt.details) for (const r of app) {
  const [a, b] = [algorithms['app 2.2.3 (before)'](r), algorithms['new, terrain'](r)];
  console.log(`${r.id.padEnd(24)} ${r.platform.padEnd(8)} climb ${r.truth.gain.toFixed(0).padStart(4)} was ${a.gain.toFixed(0).padStart(4)} now ${b.gain.toFixed(0).padStart(4)}   distance ${r.truth.distance.toFixed(0).padStart(5)} was ${a.distance.toFixed(0).padStart(5)} now ${b.distance.toFixed(0).padStart(5)}`);
}
if (opt.json) fs.writeFileSync(opt.json, JSON.stringify(results, null, 2));
