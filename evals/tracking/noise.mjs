#!/usr/bin/env node
/**
 * Measures how noisy phones really are, from real recordings against LiDAR and trail centrelines.
 *   node evals/tracking/noise.mjs --recordings data/recordings --terrain data/dem
 */
import { parseArgs } from 'node:util';
import path from 'node:path';
import { ROOT, loadRecordings, loadTerrain, loadTrails, toXY, sd, median, quantile } from './data.mjs';

const { values: opt } = parseArgs({ options: {
  recordings: { type: 'string', default: path.join(ROOT, 'data/recordings') },
  terrain: { type: 'string', default: path.join(ROOT, 'data/dem') },
} });
const terrain = loadTerrain(opt.terrain), trails = loadTrails();
const recs = loadRecordings(opt.recordings).filter((r) => r.points.length > 200);
const f = (v, n = 1) => (v == null || !Number.isFinite(v) ? '-' : v.toFixed(n));

for (const platform of ['ios', 'android', 'other']) {
  const bias = [], spread = [], cross = [], acc = [], still = [], stepNoise = [], lag = new Map(), latLag = new Map();
  let n = 0;
  for (const r of recs.filter((q) => q.platform === platform)) {
    const e = r.points.map((p) => { const h = terrain.heightAt(p.latitude, p.longitude); return h == null || p.altitude == null ? null : p.altitude - h; });
    const ok = e.filter((v) => v != null);
    if (ok.length < 200 || quantile(ok, 0.95) - quantile(ok, 0.05) > 40) continue;
    n++;
    const m = median(ok);
    bias.push(m); spread.push(sd(ok));
    const near = r.points.map((p) => trails.nearest(...toXY(p)));
    r.points.forEach((p, i) => {
      if (near[i]?.d < 20) { cross.push(near[i].d); }
      if (p.accuracy != null) acc.push(p.accuracy);
      if (!i) return;
      const q = r.points[i - 1], dt = (p.timestamp - q.timestamp) / 1000;
      if (e[i] != null && e[i - 1] != null && dt < 10) stepNoise.push(e[i] - e[i - 1]);
      if (p.speed != null && p.speed >= 0 && p.speed < 0.15 && q.speed < 0.15 && dt > 4) {
        const [ax, ay] = toXY(q), [bx, by] = toXY(p); still.push(Math.hypot(ax - bx, ay - by));
      }
    });
    // Structure function: sd of the change in error over a time lag, halved => error correlated below that lag.
    for (const L of [5, 15, 30, 60, 120, 300, 600, 1200]) {
      let j = 0;
      for (let i = 0; i < r.points.length; i += 5) {
        while (j < r.points.length && r.points[j].timestamp - r.points[i].timestamp < L * 1000) j++;
        if (j >= r.points.length) break;
        if (r.points[j].timestamp - r.points[i].timestamp > L * 1300 + 2000) continue;
        if (e[i] != null && e[j] != null) (lag.get(L) ?? lag.set(L, []).get(L)).push(e[j] - e[i]);
        if (near[i]?.d < 20 && near[j]?.d < 20 && near[i].trail === near[j].trail)
          (latLag.get(L) ?? latLag.set(L, []).get(L)).push(near[i].d * near[i].side - near[j].d * near[j].side);
      }
    }
  }
  console.log(`\n== ${platform}: ${n} recordings`);
  if (!n) continue;
  console.log(`altitude offset from LiDAR: median ${f(median(bias))} m (5-95%: ${f(quantile(bias, .05))}..${f(quantile(bias, .95))}), within-recording sd: median ${f(median(spread))}, p95 ${f(quantile(spread, .95))}`);
  console.log(`sideways distance from trail: median ${f(median(cross))} m, p95 ${f(quantile(cross, .95))}; reported accuracy: ${acc.length ? `median ${f(median(acc))}, p95 ${f(quantile(acc, .95))}` : '-'}`);
  console.log(`apparent movement per sample when speed says stopped: median ${still.length ? f(median(still)) : '-'} m, ${still.length} samples`);
  console.log('lag s | sd of altitude-error change | sd of sideways-error change');
  for (const [L, v] of lag) console.log(`${String(L).padStart(5)} | ${f(sd(v), 2).padStart(6)} | ${latLag.has(L) ? f(sd(latLag.get(L)), 2).padStart(6) : '-'}  (n=${v.length})`);
}
