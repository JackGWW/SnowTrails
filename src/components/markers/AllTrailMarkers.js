import React from 'react';
import Mapbox from '@rnmapbox/maps';

// Import marker icons (PNG versions for Mapbox)
const circleIcon = require('../../../assets/trailMarkers/circle.png');
const squareIcon = require('../../../assets/trailMarkers/square.png');
const diamondIcon = require('../../../assets/trailMarkers/diamond.png');
const benchIcon = require('../../../assets/trailMarkers/bench.png');

// Import all markers GeoJSON data
const allMarkersData = require('../../../data/json/all_markers.json');

// Add the Bench POI marker to the GeoJSON data
const markersWithBench = {
  ...allMarkersData,
  features: [
    ...allMarkersData.features,
    {
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [-80.363259455189109, 44.512641029432416],
      },
      properties: {
        id: 'bench-poi',
        trailName: 'The Bench',
        iconType: 'Bench',
      },
    },
  ],
};

/**
 * AllTrailMarkers - Renders all trail markers using a single Mapbox SymbolLayer.
 * Markers are display-only; tap on trails to see trail info.
 */
const AllTrailMarkers = () => {
  return (
    <>
      {/* Register marker icons with Mapbox */}
      <Mapbox.Images
        images={{
          Circle: circleIcon,
          Square: squareIcon,
          Diamond: diamondIcon,
          Bench: benchIcon,
        }}
      />

      {/* All markers as a single ShapeSource + SymbolLayer */}
      <Mapbox.ShapeSource
        id="all-trail-markers-source"
        shape={markersWithBench}
      >
        <Mapbox.SymbolLayer
          id="all-trail-markers-layer"
          style={{
            iconImage: ['get', 'iconType'],
            // Scale factor for 400x400 PNG icons to achieve ~5-35px display sizes
            iconSize: [
              'interpolate',
              ['linear'],
              ['zoom'],
              12, 0.015,
              13, 0.022,
              14, 0.035,
              15, 0.045,
              16, 0.058,
              17, 0.072,
              18, 0.088,
            ],
            iconAllowOverlap: true,
            iconIgnorePlacement: true,
          }}
        />
      </Mapbox.ShapeSource>
    </>
  );
};

export default AllTrailMarkers;
