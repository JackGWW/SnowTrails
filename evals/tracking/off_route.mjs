#!/usr/bin/env node
/**
 * Shows how reliably people are told that they left their route (src/services/OffRouteWatch.ts).
 *   node evals/tracking/off_route.mjs [--recordings dir]
 * Prints no positions. See README.md.
 */
import path from 'node:path';
import { parseArgs } from 'node:util';
import { ROOT, fromXY, loadRecordings, median, quantile, toXY } from './data.mjs';
import { rng } from './simulate.mjs';
import { RouteGuide, TrackProcessor, buildWalk, getEnd, getExits, getPointAt, getStretchPoints, routes, stretches } from './app.mjs';

const { values: opt } = parseArgs({ options: {
  recordings: { type: 'string', default: path.join(ROOT, 'data/recordings') },
} });
const distance = ([ax, ay], [bx, by]) => Math.hypot(ax - bx, ay - by);

/** Follows a route with the app's own filter and guide. Returns when it said that they had left. */
function follow(route, points) {
  const told = [];
  const guide = new RouteGuide({
    isRecording: () => true,
    getRecordingStart: () => null,
    track: () => {},
    storage: { get: () => null, set: () => {} },
    offRoute: { notify: () => told.push(now), clear: () => {} },
  });
  const processor = new TrackProcessor();
  let now = 0;
  guide.followRoute({ route, isReversed: false });
  for (const point of points) {
    now = point.timestamp;
    const { displayCoordinate } = processor.process(point);
    if (displayCoordinate) guide.handlePosition(displayCoordinate, displayCoordinate);
  }
  return told;
}

const lines = stretches.map((_, i) => getStretchPoints(i).map(toXY));
const toSegment = ([x, y], [ax, ay], [bx, by]) => {
  const dx = bx - ax, dy = by - ay, t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
};
const toLine = (p, line) => {
  let best = Infinity;
  for (let i = 1; i < line.length; i++) best = Math.min(best, toSegment(p, line[i - 1], line[i]));
  return best;
};
const junctions = new Map();
stretches.forEach((s, i) => { junctions.set(s.from, lines[i][0]); junctions.set(s.to, lines[i].at(-1)); });

/** The stretches that someone followed one after another, as routes that they were surely on. */
function findRoutes(points) {
  const xy = points.map(toXY), visits = [];
  for (const [junction, at] of junctions) {
    let best = null;
    xy.forEach((p, i) => {
      const d = distance(p, at);
      if (d < 30) { if (!best || d < best.d) best = { i, d, junction }; }
      else if (best) { visits.push(best); best = null; }
    });
    if (best) visits.push(best);
  }
  visits.sort((a, b) => a.i - b.i);
  const found = [];
  let steps = [], from = 0, to = 0;
  const finish = () => { if (steps.length) found.push({ steps, points: points.slice(from, to + 1) }); steps = []; };
  for (let a = 0; a < visits.length; a++) {
    if (steps.length && visits[a].i < to) continue;
    let leg = null;
    for (let b = a + 1; b < Math.min(a + 6, visits.length) && !leg; b++) {
      const part = xy.slice(visits[a].i, visits[b].i + 1);
      for (const [stretch, direction] of getExits(visits[a].junction)) {
        if (getEnd([stretch, direction]) !== visits[b].junction) continue;
        // Only the middle of the errors counts, so that hikes with bad GPS aren't left out.
        const off = part.map((p) => toLine(p, lines[stretch]));
        const isCovered = lines[stretch].filter((p) => toLine(p, part) < 40).length > lines[stretch].length * 0.85;
        if (part.length > 2 && median(off) < 20 && isCovered && (!leg || median(off) < leg.off)) leg = { stretch, direction, off: median(off), b };
      }
    }
    if (leg) {
      const isNext = steps.length && getEnd(steps.at(-1)) === visits[a].junction && visits[a].i - to < 30;
      if (!isNext) { finish(); from = visits[a].i; }
      steps.push([leg.stretch, leg.direction]);
      to = visits[leg.b].i;
    }
  }
  finish();
  return found.filter(({ steps: s, points: p }) => p.length > 30 && s.reduce((sum, [i]) => sum + stretches[i].length, 0) > 500);
}
const asRoute = (steps) => ({ id: 'bench', name: '', placeId: 'alpine', description: '', isThereAndBack: false, level: 'hard', climb: 0, descent: 0, steps });

const hikes = loadRecordings(opt.recordings).filter((r) => r.points.length > 30).flatMap((r) => findRoutes(r.points));
const km = hikes.reduce((sum, h) => sum + buildWalk(h.steps).length, 0) / 1000;
const hours = hikes.reduce((sum, h) => sum + h.points.at(-1).timestamp - h.points[0].timestamp, 0) / 3600000;
console.log(`${hikes.length} walks along known trails (${km.toFixed(0)} km, ${hours.toFixed(0)} hours), followed as a route. Told that they left it, although they didn't:`);

const move = (p, dx, dy, accuracy) => { const [x, y] = toXY(p); return { ...p, ...fromXY([x + dx, y + dy]), accuracy }; };
/** Error that wanders, forgetting its past over `tau` seconds. */
const drift = (points, seed, sigma, accuracy, tau = 90) => {
  const r = rng(seed);
  let dx = sigma * r.n(), dy = sigma * r.n(), last = points[0].timestamp;
  return points.map((p) => {
    const k = Math.exp(-(p.timestamp - last) / 1000 / tau), n = sigma * Math.sqrt(1 - k * k);
    dx = dx * k + n * r.n(); dy = dy * k + n * r.n(); last = p.timestamp;
    return move(p, dx, dy, accuracy + 10 * r.u());
  });
};
const middle = (points) => points[Math.floor(points.length / 2)].timestamp;
const ON_ROUTE = {
  'as recorded': (p) => p,
  'poor GPS (15 m of drift)': (p, i) => drift(p, i, 15, 10),
  'very poor GPS (25 m of drift)': (p, i) => drift(p, i, 25, 20),
  'very poor GPS that claims to be good': (p, i) => drift(p, i, 25, 5),
  'jumps of 80 to 250 m, every 40 s': (p, i) => {
    const r = rng(i);
    let next = p[0].timestamp + 40000 * r.u();
    return p.map((q) => {
      if (q.timestamp < next) return q;
      next = q.timestamp + 80000 * r.u();
      const a = 2 * Math.PI * r.u(), d = 80 + 170 * r.u();
      return move(q, d * Math.cos(a), d * Math.sin(a), 10 + 25 * r.u());
    });
  },
  '100 m off for a whole minute': (p) => p.map((q) => (q.timestamp > middle(p) && q.timestamp < middle(p) + 60000 ? move(q, 100, 0, 10) : q)),
  'a 20 minute rest with drifting GPS': (p, i) => {
    const at = Math.floor(p.length / 2), rest = Array.from({ length: 240 }, (_, k) => ({ ...p[at], timestamp: p[at].timestamp + k * 5000 }));
    return [...p.slice(0, at), ...drift(rest, i, 35, 12), ...p.slice(at).map((q) => ({ ...q, timestamp: q.timestamp + 20 * 60000 }))];
  },
};
for (const [name, change] of Object.entries(ON_ROUTE)) {
  const told = hikes.map(({ steps, points }, i) => follow(asRoute(steps), change(points, i)));
  console.log(name.padEnd(40), `${told.filter((t) => t.length).length} of ${hikes.length}`);
}

/** Walks at an ordinary pace with ordinary GPS, and takes a wrong turn at a junction. */
function walkWrong(route, at, exit, meters, seed, { returns = false } = {}) {
  const r = rng(seed), right = buildWalk(route.steps.slice(0, at)), path = [];
  for (let d = Math.max(0, right.length - 400); d < right.length; d += 3) path.push(getPointAt(right, d));
  const steps = [exit];
  let wrong = buildWalk(steps);
  while (wrong.length < meters) {
    const next = getExits(getEnd(steps.at(-1))).filter(([s]) => s !== steps.at(-1)[0]);
    if (!next.length) break;
    steps.push(next[Math.floor(r.u() * next.length)]);
    wrong = buildWalk(steps);
  }
  const out = [];
  for (let d = 0; d < Math.min(meters, wrong.length); d += 3) out.push(getPointAt(wrong, d));
  path.push(...out, ...(returns ? [...out].reverse() : []));
  const all = path.map((p, i) => ({ ...p, altitude: null, verticalAccuracy: null, speed: 1, accuracy: 5, timestamp: Date.UTC(2026, 0, 10, 15) + i * 3000 }));
  return { truth: all, points: drift(all, seed, 5, 5) };
}
const mistakes = routes.flatMap((route, i) => {
  const used = new Set(route.steps.map(([s]) => s));
  return route.steps.slice(0, -1).flatMap((step, k) =>
    getExits(getEnd(step)).filter(([s]) => !used.has(s)).map((exit, n) => ({ route, at: k + 1, exit, seed: i * 1000 + k * 10 + n })));
});
const offsetsOf = ({ route }, truth) => { const line = buildWalk(route.steps).points.map(toXY); return truth.map((p) => toLine(toXY(p), line)); };
let missed = 0, early = 0;
const delays = [], away = [], walks = [];
for (const mistake of mistakes) {
  const { truth, points } = walkWrong(mistake.route, mistake.at, mistake.exit, 1200, mistake.seed);
  const offsets = offsetsOf(mistake, truth), left = offsets.findIndex((d) => d > 60);
  const walk = buildWalk(mistake.route.steps), before = buildWalk(mistake.route.steps.slice(0, mistake.at)).length;
  if (walk.length - before < 200) continue;
  // Back past where the route ends, so they are done with it.
  const end = toXY(walk.points.at(-1));
  if (truth.some((p) => distance(toXY(p), end) < 25)) continue;
  // Clearly wrong: more than 100 m away for four minutes in a row.
  let run = 0, longest = 0;
  for (const d of offsets) { run = d > 100 ? run + 1 : 0; longest = Math.max(longest, run); }
  if (longest * 3 < 240) continue;
  walks.push(mistake);
  const [told] = follow(mistake.route, points);
  if (told === undefined) { missed++; continue; }
  const k = truth.findIndex((p) => p.timestamp >= told);
  if (left < 0 || k < left) { early++; continue; }
  delays.push((k - left) * 3 / 60); away.push(offsets[k]);
}
const spread = (a, digits) => [0.5, 0.9].map((q) => quantile(a, q).toFixed(digits)).join(', 90% within ');
console.log(`\n${walks.length} wrong turns on the suggested routes, walked on for 1.2 km: ${missed} never told, ${early} told too early`);
console.log(`Minutes after getting 60 m away: median ${spread(delays, 1)}`);
console.log(`Metres from the route by then: median ${spread(away, 0)}`);
for (const meters of [80, 120, 160]) {
  const told = walks.filter((m) => follow(m.route, walkWrong(m.route, m.at, m.exit, meters, m.seed, { returns: true }).points).length);
  console.log(`Noticed by themselves after ${meters} m, and told anyway: ${told.length} of ${walks.length}`);
}
