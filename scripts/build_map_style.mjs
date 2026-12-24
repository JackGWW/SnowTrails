/**
 * Builds the app's winter map style (src/components/map/winterStyle.json) from the summer style in
 * Mapbox Studio. Run it again after changing either:
 *
 *   node scripts/build_map_style.mjs
 */
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(import.meta.dirname, '..');
const OUTPUT = path.join(ROOT, 'src/components/map/winterStyle.json');
const BASE_STYLE = 'https://api.mapbox.com/styles/v1/jackgww/ckixum56n651w19npcrja4rnq';

const VECTOR_TILESETS = 'mapbox.mapbox-terrain-v2,mapbox.mapbox-streets-v8';
const VECTOR_URL = `mapbox://${VECTOR_TILESETS}`;
const VECTOR_TILES = `mapbox://tiles/${VECTOR_TILESETS}/{z}/{x}/{y}.vector.pbf`;

const SNOW = '#F7FAFC';
const WOODS = '#CFE0D8';
const WATER = '#B5D8EC';
const LABEL = '#4A5B6B';

const PAINT = {
  land: { 'background-color': SNOW },
  'landcover-outdoors': { 'fill-color': WOODS, 'fill-opacity': 0.9 },
  landuse: {
    'fill-color': ['match', ['get', 'class'], ['wood', 'scrub', 'grass', 'park'], WOODS, '#EDF2F5'],
    'fill-opacity': 0.9,
  },
  'national-park': { 'fill-color': '#BFD8CB', 'fill-opacity': 0.5 },
  waterway: { 'line-color': '#8FC1DE' },
  water: { 'fill-color': WATER },
  'contour-line': {
    'line-color': '#4F7F93',
    'line-opacity': ['match', ['get', 'index'], [5, 10], 0.42, 0.2],
  },
  'contour-label': { 'text-color': '#4A7385', 'text-halo-color': SNOW },
  'land-structure-polygon': { 'fill-color': SNOW },
  building: { 'fill-color': '#CBD5DE', 'fill-outline-color': '#B5C2CE' },
  'building-outline': { 'line-color': '#B5C2CE' },
  aerialway: { 'line-color': '#7C8B99' },
};

/** Summer details, and road names, which compete with the trail names. */
const REMOVED = /^(national-park_tint-band|waterway-shadow|water-shadow)$|road-label|golf|ferry-aerial/;
const ROAD_EDGE = /^(road|bridge|tunnel).*case$/;
const PLACE_LABEL = /poi|natural-point|settlement/;

const HILLSHADE = {
  id: 'hillshade',
  type: 'hillshade',
  source: 'winter-dem',
  paint: {
    'hillshade-shadow-color': '#3F6E8C',
    'hillshade-highlight-color': '#FFFFFF',
    'hillshade-accent-color': '#6E97B0',
    'hillshade-exaggeration': 0.42,
    'hillshade-illumination-direction': 315,
  },
};

function toWinter(layer) {
  if (layer.id === 'hillshade') return HILLSHADE;
  const paint = { ...layer.paint, ...PAINT[layer.id] };
  if (ROAD_EDGE.test(layer.id)) paint['line-color'] = '#D3DCE4';
  if (layer.type === 'symbol' && PLACE_LABEL.test(layer.id)) {
    Object.assign(paint, {
      'text-color': LABEL,
      'text-halo-color': '#FFFFFF',
      'text-halo-width': 1.2,
    });
  }
  const { metadata, ...rest } = layer;
  return { ...rest, paint };
}

const mapConfig = fs.readFileSync(path.join(ROOT, 'src/utils/mapConfig.ts'), 'utf8');
const token = mapConfig.match(/pk\.[\w.-]+/)[0];
const response = await fetch(`${BASE_STYLE}?access_token=${token}`);
if (!response.ok) throw new Error(`Could not load the base style: ${response.status}`);
const base = await response.json();

const missing = Object.keys(PAINT).filter((id) => !base.layers.some((layer) => layer.id === id));
if (missing.length > 0) throw new Error(`The base style no longer has: ${missing.join(', ')}`);

// The sources list their tiles, because Mapbox draws nothing at all until it has looked up a url,
// which it can't without a signal. See useMapStyle.
const { composite, ...others } = base.sources;
if (composite?.url !== VECTOR_URL || Object.keys(others).length > 0) {
  throw new Error('The base style has other sources now: update them here and in useMapStyle');
}

const style = {
  version: base.version,
  name: 'SnowTrails Winter',
  sources: {
    composite: { type: 'vector', maxzoom: 16, tiles: [VECTOR_TILES] },
    'winter-dem': {
      type: 'raster-dem',
      tiles: ['mapbox://tiles/raster/v1/mapbox.mapbox-terrain-dem-v1/{z}/{x}/{y}.png'],
      tileSize: 512,
      maxzoom: 14,
    },
  },
  sprite: base.sprite,
  glyphs: base.glyphs,
  layers: base.layers.filter(({ id }) => !REMOVED.test(id)).map(toWinter),
};
fs.writeFileSync(OUTPUT, `${JSON.stringify(style)}\n`);
console.log(`Wrote ${path.relative(ROOT, OUTPUT)} (${style.layers.length} layers)`);
