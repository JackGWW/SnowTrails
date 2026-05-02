// Free / no-key basemap styles for MapLibre.
// Esri's World Imagery is free for non-commercial use; OpenTopoMap is OSM-derived topo tiles.

export const BASEMAPS = {
  satellite: {
    version: 8,
    sources: {
      'esri-world-imagery': {
        type: 'raster',
        tiles: [
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
        ],
        tileSize: 256,
        attribution:
          'Imagery © Esri & contributors',
        maxzoom: 19,
      },
    },
    layers: [{ id: 'satellite', type: 'raster', source: 'esri-world-imagery' }],
  },
  topo: {
    version: 8,
    sources: {
      'opentopomap': {
        type: 'raster',
        tiles: [
          'https://a.tile.opentopomap.org/{z}/{x}/{y}.png',
          'https://b.tile.opentopomap.org/{z}/{x}/{y}.png',
          'https://c.tile.opentopomap.org/{z}/{x}/{y}.png',
        ],
        tileSize: 256,
        attribution: '© OpenTopoMap (CC-BY-SA), © OpenStreetMap contributors',
        maxzoom: 17,
      },
    },
    layers: [{ id: 'topo', type: 'raster', source: 'opentopomap' }],
  },
};
