#!/usr/bin/env node
/**
 * Shows when the app would remind people of a forgotten recording (src/services/HikeWatch.ts).
 *   node evals/tracking/forgotten.mjs [--recordings dir]
 * Prints no positions. See README.md.
 */
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ROOT, fromXY, loadRecordings, loadTrails, median, quantile, toXY } from './data.mjs';
import { rng } from './simulate.mjs';
import { HikeWatch, STILL_MS, TrackProcessor, createTerrainLookup, measureRoute } from './app.mjs';

const { values: opt } = parseArgs({ options: {
  recordings: { type: 'string', default: path.join(ROOT, 'data/recordings') },
} });
const { nearest } = loadTrails();
const terrainHeightAt = createTerrainLookup(JSON.parse(fs.readFileSync(path.join(ROOT, 'data/json/park_terrain.json'))));
// `nearest` looks no further than the neighbouring 25 m cells, so search outwards from there.
const distanceToTrail = (p) => {
  const [x, y] = toXY(p);
  let best = nearest(x, y)?.d ?? Infinity;
  for (let r = 25; r <= 225 && best > r; r += 25)
    for (let a = 0; a < 360; a += 15) {
      const n = nearest(x + r * Math.cos((a * Math.PI) / 180), y + r * Math.sin((a * Math.PI) / 180));
      if (n) best = Math.min(best, Math.hypot(n.x - x, n.y - y));
    }
  return best;
};
const minutes = (ms) => (ms / 60000).toFixed(0).padStart(5);

/** Replays points, asking just before each one too, because phones can be silent while they lie still. */
function replay(points, until = points.at(-1).timestamp, resumedAt = null) {
  let watch = new HikeWatch(distanceToTrail);
  const questions = [];
  let previous = null;
  const ask = (now) => {
    const end = watch.getEnd(now);
    if (end && !previous) questions.push({ ...end, askedAt: end.reason === 'still' ? Math.max(end.time + STILL_MS, points[0].timestamp) : now });
    previous = end;
  };
  for (const point of points) {
    // The app starts watching afresh after a pause.
    if (point.timestamp === resumedAt) watch = new HikeWatch(distanceToTrail, true);
    ask(point.timestamp - 1);
    watch.add(point);
    ask(point.timestamp);
  }
  ask(until);
  return { questions, end: previous };
}

/** The first point after a long pause. Recordings only say how long they were paused in all. */
function findResume({ points, stored }) {
  if (stored.duration == null) return null;
  const pausedMs = points.at(-1).timestamp - points[0].timestamp - stored.duration * 1000;
  const gaps = points.slice(1).map((p, i) => ({ ms: p.timestamp - points[i].timestamp, at: p.timestamp }));
  const longest = gaps.reduce((a, b) => (b.ms > a.ms ? b : a));
  return pausedMs > 2 * 60000 && longest.ms > pausedMs * 0.8 ? longest.at : null;
}

/** Whether they stopped recording as soon as they were done. */
function isMovingAtEnd(points) {
  const last = points.at(-1), before = points.findLast((p) => last.timestamp - p.timestamp > 4 * 60000);
  const [ax, ay] = toXY(before), [bx, by] = toXY(last);
  return Math.hypot(ax - bx, ay - by) > 120;
}

const recordings = loadRecordings(opt.recordings).filter((r) => r.points.length > 20);
let interrupted = 0, forgotten = 0;
const distanceErrors = [], climbErrors = [], finished = [], indoors = [];
for (const recording of recordings) {
  const { platform, points } = recording;
  const start = points[0].timestamp, last = points.at(-1).timestamp;
  const { questions, end: final } = replay(points, last, findResume(recording));
  interrupted += questions.length - (final ? 1 : 0);
  if (final) {
    forgotten++;
    console.log(platform.padEnd(8), final.reason.padEnd(6), 'recorded', minutes(last - start), 'min, hike', minutes(final.time - start), 'min, earlier questions', questions.length - 1);
    // Short ones can be people who were only resting.
    if (final.reason === 'still' && last - final.time > 60 * 60000) indoors.push(getWander(points.filter((p) => p.timestamp > final.time + 5 * 60000)));
  } else if (!questions.length && last - start > 30 * 60000 && points.length > 300 && isMovingAtEnd(points)) finished.push(points);

  // Cutting a route short measures it again. That has to agree with the figures shown until then.
  const processor = new TrackProcessor({ terrainHeightAt });
  const route = [];
  let live;
  for (const point of points) {
    live = processor.process(point);
    if (live.recordedCoordinate) route.push(live.recordedCoordinate);
  }
  if (live.distance < 1000) continue;
  const again = measureRoute(route, terrainHeightAt);
  distanceErrors.push(Math.abs(again.distance / live.distance - 1) * 100);
  if (live.elevationGain > 50) climbErrors.push(Math.abs(again.elevationGain / live.elevationGain - 1) * 100);
}
console.log(`\n${recordings.length} recordings: ${forgotten} look forgotten, ${interrupted} questions to people who went on hiking`);
console.log(`Measuring a route again differs by ${median(distanceErrors).toFixed(2)}% (at most ${Math.max(...distanceErrors).toFixed(1)}%) in distance and ${median(climbErrors).toFixed(2)}% (at most ${Math.max(...climbErrors).toFixed(1)}%) in climb`);

// Recordings can't say when people really finished, and hold only the better fixes. So this adds
// endings to finished hikes, where that is known, with worse GPS than the recordings have.
/** How the GPS of a phone left indoors moved about, in metres from the middle. */
function getWander(points) {
  const xy = points.map(toXY), middle = [0, 1].map((i) => median(xy.map((p) => p[i])));
  return points
    .map((p, i) => ({ ms: p.timestamp - points[0].timestamp, dx: xy[i][0] - middle[0], dy: xy[i][1] - middle[1], accuracy: p.accuracy ?? 15 }))
    .filter(({ dx, dy }) => Math.hypot(dx, dy) < 100);
}

function simulate(points, seed) {
  const r = rng(seed), route = [...points];
  let [x, y] = toXY(points.at(-1)), t = points.at(-1).timestamp;
  const fix = (dx, dy, accuracy) => route.push({ ...fromXY([x + dx, y + dy]), timestamp: t, accuracy });
  const moveTo = (tx, ty, speed, every, noise) => {
    for (let left; (left = Math.hypot(tx - x, ty - y)) > 1; ) {
      const step = Math.min(left, speed * every);
      x += ((tx - x) / left) * step; y += ((ty - y) / left) * step; t += every * 1000;
      fix(noise * r.n(), noise * r.n(), 8 + 10 * r.u());
    }
  };
  const phone = {
    route,
    finishedAt: t,
    get now() { return t; },
    silent(min) { t += min * 60000; },
    recordedIndoors(min) {
      const wander = indoors[seed % indoors.length], from = r.u() * Math.max(0, wander.at(-1).ms - min * 60000), began = t;
      for (const w of wander) if (w.ms > from && w.ms < from + min * 60000) { t = began + w.ms - from; fix(w.dx, w.dy, w.accuracy); }
      t = began + min * 60000;
    },
    /** Error that drifts, and a stray fix or two every minute. */
    badGps(min, sigma = 35) {
      for (let dx = 0, dy = 0, end = t + min * 60000; t < end; ) {
        const s = 3 + 6 * r.u(), k = Math.exp(-s / 90), n = sigma * Math.sqrt(1 - k * k);
        t += s * 1000; dx = dx * k + n * r.n(); dy = dy * k + n * r.n();
        const isStray = r.u() < s / 40, a = 2 * Math.PI * r.u(), d = isStray ? 80 + 170 * r.u() : 0;
        fix(dx + d * Math.cos(a), dy + d * Math.sin(a), 15 + 35 * r.u());
      }
    },
    moveAbout(min, radius = 70) {
      const [cx, cy] = [x, y];
      for (const end = t + min * 60000; t < end; ) {
        const a = 2 * Math.PI * r.u(), d = radius * Math.sqrt(r.u());
        moveTo(cx + d * Math.cos(a), cy + d * Math.sin(a), 1, 3, 8);
        for (const until = t + (3 + 7 * r.u()) * 60000; t < until; ) { t += 8000; fix(8 * r.n(), 8 * r.n(), 12 + 10 * r.u()); }
      }
    },
    walk(m) { const a = 2 * Math.PI * r.u(); moveTo(x + m * Math.cos(a), y + m * Math.sin(a), 1.2, 3, 4); },
    drive(min) { const a = 2 * Math.PI * r.u(), m = 14 * 60 * min; moveTo(x + m * Math.cos(a), y + m * Math.sin(a), 14, 5, 5); },
  };
  return phone;
}

const ENDINGS = {
  'phone lies still': (p) => p.silent(90),
  'indoors, as recorded': (p) => p.recordedIndoors(90),
  'indoors, very bad GPS': (p) => p.badGps(90),
  'moving about the lodge': (p) => p.moveAbout(90),
  'lodge, then driving home': (p) => { p.moveAbout(50); p.walk(150); p.silent(4); p.drive(10); },
  'driving home at once': (p) => { p.silent(1); p.drive(10); },
};
console.log(`\n${finished.length} finished hikes with an ending added: when the app says they finished, in minutes after they did`);
for (const [name, add] of Object.entries(ENDINGS)) {
  const errors = [];
  finished.forEach((points, i) => {
    const phone = simulate(points, i);
    add(phone);
    const { end } = replay(phone.route, phone.now);
    if (end) errors.push((end.time - phone.finishedAt) / 60000);
  });
  const [low, mid, high] = [0.05, 0.5, 0.95].map((q) => quantile(errors, q).toFixed(1).padStart(5));
  console.log(name.padEnd(26), `missed ${String(finished.length - errors.length).padStart(2)}, median ${mid}, 90% within ${low} to ${high}`);
}

const shift = (points, ms) => points.map((p) => ({ ...p, timestamp: p.timestamp + ms }));
const HIKING_ON = {
  '20 minute lunch, very bad GPS': (points, i) => {
    const half = Math.floor(points.length / 2), phone = simulate(points.slice(0, half), i);
    phone.badGps(20);
    return [...phone.route, ...shift(points.slice(half), phone.now - phone.finishedAt)];
  },
  '45 minutes in the lodge first': (points, i) => {
    const phone = simulate(points.slice(0, 1), i);
    phone.badGps(45);
    return [...phone.route, ...shift(points.slice(1), phone.now - phone.finishedAt)];
  },
  'driving to the trail first': (points) => {
    const [x, y] = toXY(points[0]);
    const drive = Array.from({ length: 150 }, (_, i) => ({ ...fromXY([x + (150 - i) * 65, y + (150 - i) * 20]), timestamp: points[0].timestamp - (150 - i) * 5000, accuracy: 8 }));
    return [...drive, ...points];
  },
  'GPS 700 m off for a minute': (points) => {
    const from = points[Math.floor(points.length / 2)].timestamp;
    return points.map((p) => { const [x, y] = toXY(p); return p.timestamp > from && p.timestamp < from + 80000 ? { ...p, ...fromXY([x + 700, y]) } : p; });
  },
};
console.log('\nPeople asked although they were still hiking');
for (const [name, change] of Object.entries(HIKING_ON)) {
  const asked = finished.filter((points, i) => replay(change(points, i)).questions.length > 0).length;
  console.log(name.padEnd(30), `${asked} of ${finished.length}`);
}
