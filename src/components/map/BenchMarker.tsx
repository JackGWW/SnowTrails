import Mapbox from '@rnmapbox/maps';

const benchIcon = require('../../../assets/trailMarkers/bench.png');

const BENCH: GeoJSON.Feature = {
  type: 'Feature',
  geometry: { type: 'Point', coordinates: [-80.363259455189109, 44.512641029432416] },
  properties: {},
};

/** The bench at the lookout. */
export default function BenchMarker() {
  return (
    <>
      <Mapbox.Images images={{ bench: benchIcon }} />
      <Mapbox.ShapeSource id="bench-source" shape={BENCH}>
        <Mapbox.SymbolLayer
          id="bench-layer"
          style={{
            iconImage: 'bench',
            // The icon is 66 pixels wide, so 0.33 shows it at 22 points.
            iconSize: [
              'interpolate',
              ['linear'],
              ['zoom'],
              12, 0.1,
              13, 0.16,
              14, 0.23,
              15, 0.3,
              16, 0.36,
              18, 0.45,
            ],
            iconAllowOverlap: true,
            iconIgnorePlacement: true,
          }}
        />
      </Mapbox.ShapeSource>
    </>
  );
}
