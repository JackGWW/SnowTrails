// "What really happened" for a real recording: match it to the surveyed trails, then drape on LiDAR.
import { toXY, fromXY } from './data.mjs';

/** Total climb with reversals smaller than `threshold` metres ignored. */
export function hysteresisGain(heights, threshold) {
  let lo = heights[0], hi = heights[0], up = false, gain = 0;
  for (const h of heights) {
    if (up) {
      if (h > hi) hi = h;
      else if (hi - h >= threshold) { gain += hi - lo; up = false; lo = h; }
    } else if (h < lo) lo = h;
    else if (h - lo >= threshold) { up = true; hi = h; }
  }
  return up ? gain + hi - lo : gain;
}

export function resample(line, step) {
  const out = [line[0]];
  let need = step;
  for (let i = 1; i < line.length; i++) {
    let [ax, ay] = line[i - 1];
    const [bx, by] = line[i];
    let d = Math.hypot(bx - ax, by - ay);
    while (d >= need) {
      ax += ((bx - ax) * need) / d; ay += ((by - ay) * need) / d;
      out.push([ax, ay]); d -= need; need = step;
    }
    need -= d;
  }
  return out;
}

const gaussian = (values, sigma) => {
  const r = Math.ceil(sigma * 3), w = Array.from({ length: 2 * r + 1 }, (_, i) => Math.exp(-((i - r) ** 2) / (2 * sigma * sigma)));
  return values.map((_, i) => {
    let s = 0, n = 0;
    for (let k = -r; k <= r; k++) { const v = values[i + k]; if (v != null) { s += v * w[k + r]; n += w[k + r]; } }
    return n ? s / n : null;
  });
};

export const REF = { sampleMeters: 2, smoothMeters: 8, thresholdMeters: 2 };
/** True climb and length along a known path. Also returns the smoothed height profile. */
export function measurePath(line, terrain, o = REF) {
  const pts = resample(line, o.sampleMeters);
  const raw = pts.map((p) => { const c = fromXY(p); return terrain.heightAt(c.latitude, c.longitude); });
  const h = o.smoothMeters ? gaussian(raw, o.smoothMeters / o.sampleMeters) : raw;
  let distance = 0;
  for (let i = 1; i < line.length; i++) distance += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]);
  return { distance, gain: hysteresisGain(h.filter((v) => v != null), o.thresholdMeters), pts, heights: h };
}

/**
 * Viterbi map-matching. States per point: the closest spot on each nearby trail. Returns null unless
 * at least `minMatched` of the walk is on surveyed trail, because off-trail truth is unknowable.
 */
export function matchToTrails(points, { trails }, { radius = 25, sigma = 6, switchCost = 9, offCost = 14, minMatched = 0.9 } = {}) {
  // 10 s medians first: enough to find the trail, and it removes standing-still scribble.
  const pts = [];
  for (let i = 0; i < points.length; ) {
    const t0 = points[i].timestamp, xs = [], ys = [];
    while (i < points.length && points[i].timestamp - t0 < 10000) { const [x, y] = toXY(points[i++]); xs.push(x); ys.push(y); }
    const mid = (a) => a.sort((p, q) => p - q)[a.length >> 1];
    pts.push([mid(xs), mid(ys)]);
  }
  const arcs = trails.map((t) => { const s = [0]; for (let i = 1; i < t.line.length; i++) s.push(s[i - 1] + Math.hypot(t.line[i][0] - t.line[i - 1][0], t.line[i][1] - t.line[i - 1][1])); return s; });
  const boxes = trails.map((t) => [Math.min(...t.line.map((p) => p[0])), Math.max(...t.line.map((p) => p[0])), Math.min(...t.line.map((p) => p[1])), Math.max(...t.line.map((p) => p[1]))]);
  const candidates = ([x, y]) => {
    const out = [{ off: true, x, y, cost: offCost }];
    trails.forEach((t, ti) => {
      const b = boxes[ti];
      if (x < b[0] - radius || x > b[1] + radius || y < b[2] - radius || y > b[3] + radius) return;
      // Every separate approach of the trail (switchback legs) is its own candidate.
      let run = null;
      const flush = () => { if (run) out.push(run); run = null; };
      for (let i = 1; i < t.line.length; i++) {
        const [ax, ay] = t.line[i - 1], [bx, by] = t.line[i], dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
        const u = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
        const px = ax + u * dx, py = ay + u * dy, d = Math.hypot(x - px, y - py);
        if (d > radius) { flush(); continue; }
        if (!run || d < run.d) run = { trail: ti, s: arcs[ti][i - 1] + u * Math.sqrt(L), x: px, y: py, d, cost: (d * d) / (2 * sigma * sigma) };
      }
      flush();
    });
    return out;
  };
  let prev = null;
  const back = [];
  for (let i = 0; i < pts.length; i++) {
    const cs = candidates(pts[i]);
    const step = i ? Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]) : 0;
    for (const c of cs) {
      if (!prev) { c.total = c.cost; continue; }
      c.total = Infinity;
      for (const p of prev) {
        const same = c.off ? p.off : p.trail === c.trail;
        const along = c.off || p.off || p.trail !== c.trail ? Math.hypot(c.x - p.x, c.y - p.y) : Math.abs(c.s - p.s);
        const v = p.total + c.cost + (same ? 0 : switchCost) + Math.min(Math.abs(along - step), 200) / 5;
        if (v < c.total) { c.total = v; c.from = p; }
      }
    }
    prev = cs; back.push(cs);
  }
  if (!prev) return null;
  let c = prev.reduce((a, b) => (b.total < a.total ? b : a));
  const path = [];
  for (; c; c = c.from) path.unshift(c);
  if (path.filter((p) => !p.off).length / path.length < minMatched) return null;
  // Follow the trail's own geometry between matches; ignore back-and-forth shorter than 12 m.
  const line = [[path[0].x, path[0].y]];
  const extend = (a, b) => {
    const L = trails[a.trail].line, S = arcs[a.trail], fwd = b.s > a.s;
    const between = L.filter((_, i) => S[i] > Math.min(a.s, b.s) && S[i] < Math.max(a.s, b.s));
    line.push(...(fwd ? between : between.reverse()), [b.x, b.y]);
  };
  let held = path[0], dir = 0;
  for (let i = 1; i < path.length; i++) {
    const p = path[i];
    if (!p.off && !held.off && p.trail === held.trail) {
      const ds = p.s - held.s;
      if (Math.sign(ds) !== dir && Math.abs(ds) < 12) continue;
      dir = Math.sign(ds) || dir; extend(held, p);
    } else {
      if (Math.hypot(p.x - held.x, p.y - held.y) < 6) { held = { ...p }; line.push([p.x, p.y]); dir = 0; continue; }
      line.push([p.x, p.y]); dir = 0;
    }
    held = p;
  }
  return line;
}
