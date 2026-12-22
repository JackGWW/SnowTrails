// Loads recordings, trail centrelines and the LiDAR terrain used as ground truth.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const M_PER_DEG_LAT = 111132;
const M_PER_DEG_LON = 111320 * Math.cos((44.523 * Math.PI) / 180);

export const toXY = (p) => [p.longitude * M_PER_DEG_LON, p.latitude * M_PER_DEG_LAT];
export const fromXY = ([x, y]) => ({ latitude: y / M_PER_DEG_LAT, longitude: x / M_PER_DEG_LON });
export const mean = (a) => a.reduce((s, v) => s + v, 0) / a.length;
export const sd = (a) => { const m = mean(a); return Math.sqrt(mean(a.map((v) => (v - m) ** 2))); };
export const quantile = (a, q) => {
  const s = [...a].sort((x, y) => x - y);
  const i = q * (s.length - 1), k = Math.floor(i);
  return s[k] + (s[Math.min(k + 1, s.length - 1)] - s[k]) * (i - k);
};
export const median = (a) => quantile(a, 0.5);

export function loadTerrain(dir) {
  const m = JSON.parse(fs.readFileSync(path.join(dir, 'terrain.json')));
  const b = fs.readFileSync(path.join(dir, 'terrain.f32'));
  const g = new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length));
  /** Bilinear ground height, or null outside coverage. */
  const heightAt = (lat, lon) => {
    const y = (lat - m.south) / m.latStep, x = (lon - m.west) / m.lonStep;
    const i = Math.floor(y), j = Math.floor(x);
    if (i < 0 || j < 0 || i >= m.rows - 1 || j >= m.cols - 1) return null;
    const k = i * m.cols + j, u = x - j, v = y - i;
    const h = (g[k] * (1 - u) + g[k + 1] * u) * (1 - v) + (g[k + m.cols] * (1 - u) + g[k + m.cols + 1] * u) * v;
    return Number.isFinite(h) ? h : null;
  };
  return { ...m, grid: g, heightAt };
}

export function parseGpx(file) {
  const xml = fs.readFileSync(file, 'utf8');
  const head = xml.slice(0, xml.indexOf('<trkpt'));
  const tag = (s, t) => s.match(new RegExp(`<st:${t}>([^<]*)<`))?.[1] ?? null;
  const num = (v) => (v == null ? null : Number(v));
  const points = [...xml.matchAll(/<trkpt\s+([^>]*)>([\s\S]*?)<\/trkpt>/g)]
    .map(([, attrs, body]) => ({
      latitude: Number(attrs.match(/lat="([^"]+)"/)[1]),
      longitude: Number(attrs.match(/lon="([^"]+)"/)[1]),
      // Newer recordings keep the phone's reading separately from the corrected height
      altitude: num(tag(body, 'rawEle') ?? body.match(/<ele>([^<]+)/)?.[1]),
      verticalAccuracy: num(tag(body, 'verticalAccuracy')),
      timestamp: Date.parse(body.match(/<time>([^<]+)/)?.[1] ?? ''),
      accuracy: num(tag(body, 'accuracy')),
      speed: num(tag(body, 'speed')),
    }))
    .filter((p) => Number.isFinite(p.timestamp));
  const device = tag(head, 'device');
  return {
    id: path.basename(file, '.gpx'),
    creator: xml.match(/creator="([^"]*)"/)?.[1] ?? '',
    platform: device == null ? 'other' : device.startsWith('iOS') ? 'ios' : 'android',
    stored: { distance: num(tag(head, 'distance')), gain: num(tag(head, 'elevationGain')), duration: num(tag(head, 'duration')) },
    points,
  };
}

export function loadRecordings(dir, { years = /^20\d\d$/ } = {}) {
  const out = [];
  for (const y of fs.readdirSync(dir).filter((d) => years.test(d) && !d.endsWith('.gpx')))
    for (const m of fs.readdirSync(path.join(dir, y)).filter((d) => /^\d\d$/.test(d)))
      for (const f of fs.readdirSync(path.join(dir, y, m)).filter((n) => n.endsWith('.gpx')).sort())
        out.push(parseGpx(path.join(dir, y, m, f)));
  return out;
}

/** Trail centrelines as arrays of [x, y] metres, plus a nearest-point query. */
export function loadTrails() {
  const xml = fs.readFileSync(path.join(ROOT, 'data/Trails.gpx'), 'utf8');
  const trails = [...xml.matchAll(/<trk>([\s\S]*?)<\/trk>/g)].map(([, t]) => ({
    name: t.match(/<name>([^<]*)/)?.[1]?.trim(),
    line: [...t.matchAll(/<trkpt\s+([^>]*)/g)].map(([, a]) =>
      toXY({ latitude: Number(a.match(/lat="([^"]+)"/)[1]), longitude: Number(a.match(/lon="([^"]+)"/)[1]) })),
  }));
  const CELL = 25, index = new Map();
  trails.forEach((t, ti) => {
    for (let i = 1; i < t.line.length; i++) {
      const [ax, ay] = t.line[i - 1], [bx, by] = t.line[i];
      for (let cx = Math.floor(Math.min(ax, bx) / CELL); cx <= Math.floor(Math.max(ax, bx) / CELL); cx++)
        for (let cy = Math.floor(Math.min(ay, by) / CELL); cy <= Math.floor(Math.max(ay, by) / CELL); cy++) {
          const k = `${cx},${cy}`;
          if (!index.has(k)) index.set(k, []);
          index.get(k).push([ti, i]);
        }
    }
  });
  const nearest = (x, y) => {
    let best = null;
    const cx = Math.floor(x / CELL), cy = Math.floor(y / CELL);
    for (let a = cx - 1; a <= cx + 1; a++) for (let b = cy - 1; b <= cy + 1; b++)
      for (const [ti, i] of index.get(`${a},${b}`) ?? []) {
        const [ax, ay] = trails[ti].line[i - 1], [bx, by] = trails[ti].line[i];
        const dx = bx - ax, dy = by - ay, L = dx * dx + dy * dy;
        const t = L ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L)) : 0;
        const px = ax + t * dx, py = ay + t * dy, d = Math.hypot(x - px, y - py);
        if (!best || d < best.d) best = { d, trail: ti, seg: i, t, x: px, y: py, side: Math.sign(dx * (y - ay) - dy * (x - ax)) };
      }
    return best;
  };
  return { trails, nearest };
}
