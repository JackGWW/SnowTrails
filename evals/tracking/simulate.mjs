// Simulated hikes along surveyed trails: true distance and climb are exact, phone noise is modelled
// on what noise.mjs measured in real recordings and checked against how wrong the shipped app was on real ones.
import { fromXY } from './data.mjs';
import { measurePath, REF } from './reference.mjs';

export function rng(seed) {
  let a = seed >>> 0;
  const u = () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  return { u, n: () => Math.sqrt(-2 * Math.log(1 - u())) * Math.cos(2 * Math.PI * u()) };
}
/** Slowly wandering error: standard deviation `sigma`, forgets its past over `tau` seconds. */
const drift = (r, sigma, tau) => { let v = sigma * r.n(); return (dt) => { const k = Math.exp(-dt / tau); v = v * k + sigma * Math.sqrt(1 - k * k) * r.n(); return v; }; };

// `typical` reproduces the distance error the shipped app really had; `harsh` has twice the short-term
// position jitter (deep forest, phone in a pocket).
const POSITION = {
  typical: { ios: { fast: [2.2, 45], slow: [2.2, 300] }, android: { fast: [2.7, 45], slow: [3.4, 300] } },
  harsh: { ios: { fast: [2.7, 20], slow: [2.2, 300] }, android: { fast: [3.3, 25], slow: [3.4, 300] } },
};
// iOS has had no distance filter since the end of 2026, because one can get the app suspended. It was 2 m.
export const PHONES = {
  ios: { altFast: [1.4, 10], altSlow: [3, 400], altWhite: 0.15, bias: 6, biasSd: 3, accuracy: 4.7, minMove: 0, minSeconds: 1 },
  android: { altFast: [0.5, 15], altSlow: [4, 400], altWhite: 0.1, bias: -34, biasSd: 3, accuracy: 3.5, minMove: 2, minSeconds: 2.5 },
};

/** Returns what the phone reports each second for a true position, or null when it reports nothing. */
function phoneSampler(r, platform, conditions, terrain) {
  const ph = { ...PHONES[platform], ...POSITION[conditions][platform] }, jitter = conditions === 'typical' ? 0.1 : 0.3;
  const e1 = drift(r, ...ph.fast), e2 = drift(r, ...ph.slow), n1 = drift(r, ...ph.fast), n2 = drift(r, ...ph.slow);
  const a1 = drift(r, ...ph.altFast), a2 = drift(r, ...ph.altSlow), bias = ph.bias + ph.biasSd * r.n();
  const start = Date.UTC(2026, 0, 10, 15);
  let last = null;
  return ([px, py], t, speed, silent) => {
    const x = px + e1(1) + e2(1) + jitter * r.n(), y = py + n1(1) + n2(1) + jitter * r.n();
    const altitudeError = bias + a1(1) + a2(1) + ph.altWhite * r.n();
    if (silent || (last && (Math.hypot(x - last.x, y - last.y) < ph.minMove || t - last.t < ph.minSeconds))) return null;
    last = { x, y, t };
    const c = fromXY([px, py]);
    return { ...fromXY([x, y]), altitude: terrain.heightAt(c.latitude, c.longitude) + altitudeError,
      accuracy: ph.accuracy * (0.8 + 0.5 * r.u()), verticalAccuracy: platform === 'ios' ? 4 : 2,
      timestamp: start + t * 1000, speed: Math.max(0, speed + 0.15 * r.n()) };
  };
}

/** A phone lying still at a random spot on a trail. */
export function restingPhone({ trails }, terrain, { seed, seconds = 1800, conditions = 'typical' }) {
  const r = rng(90000 + seed), { line } = trails[Math.floor(r.u() * trails.length)], at = line[Math.floor(r.u() * line.length)];
  const sample = phoneSampler(r, seed % 4 === 3 ? 'android' : 'ios', conditions, terrain);
  return Array.from({ length: seconds }, (_, t) => sample(at, t, 0, false)).filter(Boolean);
}

export function simulateHikes({ trails }, terrain, { count = 60, seed = 1, conditions = 'typical', minGain = 40 } = {}) {
  const long = trails.filter((t) => measurePath(t.line, terrain).distance > 600);
  return Array.from({ length: count }, (_, k) => {
    const r = rng(seed * 1000 + k), platform = k % 4 === 3 ? 'android' : 'ios';
    let pick, line, pts, distance, gain;
    do {
      pick = long[Math.floor(r.u() * long.length)];
      line = r.u() < 0.5 ? pick.line : [...pick.line].reverse();
      if (r.u() < 0.6) line = [...line, ...[...line].reverse().slice(1)];
      ({ pts, distance, gain } = measurePath(line, terrain, REF));
    } while (gain < minGain);
    const sample = phoneSampler(r, platform, conditions, terrain), pace = drift(r, 0.18, 60), base = 0.9 + 0.5 * r.u();
    const points = [];
    let s = 0, t = 0, rest = r.u() < 0.5 ? 60 * r.u() : 0, outage = 0;
    while (s < distance - 1) {
      t++;
      if (rest > 0) rest--;
      else { s += Math.max(0.2, base + pace(1)); if (r.u() < 1 / 700) rest = 30 + 330 * r.u() ** 2; }
      if (outage > 0) outage--;
      else if (r.u() < 1 / 2400) outage = 20 + 80 * r.u();
      const point = sample(pts[Math.min(Math.floor(s / REF.sampleMeters), pts.length - 1)], t, rest > 0 ? 0 : base, outage > 0);
      if (point) points.push(point);
    }
    return { id: `sim-${k}-${pick.name}`, platform, points, truth: { distance, gain } };
  });
}
