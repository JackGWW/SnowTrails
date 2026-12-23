import { XMLParser, XMLBuilder } from 'fast-xml-parser';

const ST_NS_URL = 'https://snowtrails.app/gpx/v1';
const GPX_NS_URL = 'http://www.topografix.com/GPX/1/1';

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '',
  parseAttributeValue: false,
  // Otherwise "true" arrives as a boolean, and saving turns every showDistance around.
  parseTagValue: false,
  trimValues: true,
});

const builder = new XMLBuilder({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  format: true,
  indentBy: '  ',
  suppressEmptyNode: false,
});

function asArray(v) {
  if (v === undefined || v === null) return [];
  return Array.isArray(v) ? v : [v];
}

/**
 * Parse a v1 Trails.gpx string into the editor's in-memory model:
 *   { trails: [{id, name, color, style, showDistance, points: [[lng,lat],...]}],
 *     markers: [{id, lat, lon, symbol, trailId}] }
 *
 * Marker IDs are synthesized client-side (lat+lon hash). They are not persisted to the GPX —
 * each save reissues stable IDs from coordinates.
 */
export function parseMaster(xml) {
  const doc = parser.parse(xml);
  const root = doc.gpx || {};

  const trails = asArray(root.trk).map((trk) => {
    const ext = trk.extensions || {};
    const points = asArray(trk.trkseg?.trkpt).map((p) => [Number(p.lon), Number(p.lat)]);
    return {
      id: getNs(ext, 'id') || slugify(trk.name || 'trail'),
      name: (trk.name || '').trim(),
      color: getNs(ext, 'color') || '#888888',
      style: getNs(ext, 'style') || 'solid',
      showDistance: (getNs(ext, 'showDistance') || 'true') === 'true',
      points,
    };
  });

  const markers = asArray(root.wpt).map((wpt) => {
    const ext = wpt.extensions || {};
    const lat = Number(wpt.lat);
    const lon = Number(wpt.lon);
    return {
      id: markerId(lat, lon),
      lat,
      lon,
      symbol: (wpt.sym || 'Circle').trim(),
      trailId: getNs(ext, 'trailId') || '',
    };
  });

  return { trails, markers };
}

/**
 * Parse a recordings GPX (any older Garmin export). We only need the geometry for display.
 * Returns an array of segments; each segment is an array of [lng, lat] points.
 */
export function parseRecording(xml) {
  const doc = parser.parse(xml);
  const root = doc.gpx || {};
  const segments = [];
  for (const trk of asArray(root.trk)) {
    for (const seg of asArray(trk.trkseg)) {
      const pts = asArray(seg.trkpt).map((p) => [Number(p.lon), Number(p.lat)]);
      if (pts.length > 1) segments.push(pts);
    }
  }
  return segments;
}

/**
 * Serialize the editor's in-memory model back to the v1 GPX schema.
 * Output is sorted (markers first, then trails) for stable diffs.
 */
export function serializeMaster({ trails, markers }) {
  const sortedTrails = [...trails].sort((a, b) => a.id.localeCompare(b.id));
  const sortedMarkers = [...markers].sort((a, b) =>
    (a.trailId || '').localeCompare(b.trailId || '') || a.lat - b.lat || a.lon - b.lon
  );

  const obj = {
    '?xml': { '@_version': '1.0', '@_encoding': 'utf-8' },
    gpx: {
      '@_xmlns': GPX_NS_URL,
      '@_xmlns:st': ST_NS_URL,
      '@_version': '1.1',
      '@_creator': 'snowtrails-web-editor',
      wpt: sortedMarkers.map((m) => ({
        '@_lat': formatCoord(m.lat),
        '@_lon': formatCoord(m.lon),
        sym: m.symbol,
        extensions: { 'st:trailId': m.trailId },
      })),
      trk: sortedTrails.map((t) => ({
        name: t.name,
        extensions: {
          'st:id': t.id,
          'st:color': t.color,
          'st:style': t.style,
          'st:showDistance': t.showDistance ? 'true' : 'false',
        },
        trkseg: {
          trkpt: t.points.map(([lng, lat]) => ({ '@_lat': formatCoord(lat), '@_lon': formatCoord(lng) })),
        },
      })),
    },
  };

  return builder.build(obj);
}

function getNs(ext, tag) {
  return ext[`st:${tag}`] ?? ext[tag];
}

function formatCoord(n) {
  return Number(n).toString();
}

function markerId(lat, lon) {
  const s = String(lat + lon);
  return s.split('.')[1]?.slice(-8) ?? s;
}

export function slugify(name) {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'trail'
  );
}
