import React from 'react';
import PropTypes from 'prop-types';
import Mapbox from '@rnmapbox/maps';

/**
 * Convert coordinates array to GeoJSON LineString format.
 * @param {Array<{latitude: number, longitude: number}>} coordinates
 * @returns {Object|null} GeoJSON Feature or null if invalid
 */
function toGeoJSON(coordinates) {
  if (!coordinates || coordinates.length < 2) return null;

  return {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: coordinates.map((c) => [c.longitude, c.latitude]),
    },
  };
}

const coordinatesPropType = PropTypes.arrayOf(
  PropTypes.shape({
    latitude: PropTypes.number.isRequired,
    longitude: PropTypes.number.isRequired,
  })
);

/**
 * Overlay route layer - dashed blue line for past recording overlay.
 */
export function OverlayRouteLayer({ coordinates }) {
  const geoJSON = toGeoJSON(coordinates);
  if (!geoJSON) return null;

  return (
    <Mapbox.ShapeSource id="overlay-route-source" shape={geoJSON}>
      <Mapbox.LineLayer
        id="overlay-route-line"
        style={{
          lineColor: '#4A90D9',
          lineWidth: 3,
          lineOpacity: 0.85,
          lineCap: 'round',
          lineJoin: 'round',
          lineDasharray: [6, 4],
        }}
      />
    </Mapbox.ShapeSource>
  );
}

OverlayRouteLayer.propTypes = {
  coordinates: coordinatesPropType,
};

OverlayRouteLayer.defaultProps = {
  coordinates: null,
};

/**
 * Current route layer - solid orange line for active recording.
 */
export function CurrentRouteLayer({ coordinates }) {
  const geoJSON = toGeoJSON(coordinates);
  if (!geoJSON) return null;

  return (
    <Mapbox.ShapeSource id="recorded-route-source" shape={geoJSON}>
      <Mapbox.LineLayer
        id="recorded-route-line"
        style={{
          lineColor: '#FF6B35',
          lineWidth: 4,
          lineCap: 'round',
          lineJoin: 'round',
        }}
      />
    </Mapbox.ShapeSource>
  );
}

CurrentRouteLayer.propTypes = {
  coordinates: coordinatesPropType,
};

CurrentRouteLayer.defaultProps = {
  coordinates: null,
};

/**
 * History detail route layer - solid orange line for viewing a past recording.
 */
export function HistoryDetailRouteLayer({ coordinates }) {
  const geoJSON = toGeoJSON(coordinates);
  if (!geoJSON) return null;

  return (
    <Mapbox.ShapeSource id="history-detail-source" shape={geoJSON}>
      <Mapbox.LineLayer
        id="history-detail-line"
        style={{
          lineColor: '#FF6B35',
          lineWidth: 4,
          lineCap: 'round',
          lineJoin: 'round',
        }}
      />
    </Mapbox.ShapeSource>
  );
}

HistoryDetailRouteLayer.propTypes = {
  coordinates: coordinatesPropType,
};

HistoryDetailRouteLayer.defaultProps = {
  coordinates: null,
};

