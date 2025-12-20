import React, { useState, useCallback, useImperativeHandle, forwardRef } from 'react';
import { Text, StyleSheet, TouchableOpacity } from 'react-native';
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
        trailDescription: 'Lookout point',
        iconType: 'Bench',
      },
    },
  ],
};

/**
 * AllTrailMarkers - Renders all trail markers using a single Mapbox SymbolLayer.
 * Uses a hybrid approach: SymbolLayer for efficient marker rendering,
 * with a single MarkerView for callout popups on tap.
 * 
 * Exposes methods via ref:
 * - showCallout(trailName, trailDescription, coordinates) - Show callout at coordinates
 * - hideCallout() - Hide the current callout
 */
const AllTrailMarkers = forwardRef((props, ref) => {
  const [selectedMarker, setSelectedMarker] = useState(null);

  // Expose methods to parent via ref
  useImperativeHandle(ref, () => ({
    showCallout: (trailName, trailDescription, coordinates) => {
      setSelectedMarker({
        coordinates,
        trailName,
        trailDescription,
      });
      // Auto-hide after 5 seconds
      setTimeout(() => {
        setSelectedMarker(null);
      }, 5000);
    },
    hideCallout: () => {
      setSelectedMarker(null);
    },
  }), []);

  const handleMarkerPress = useCallback((event) => {
    if (event.features && event.features.length > 0) {
      const feature = event.features[0];
      setSelectedMarker({
        coordinates: feature.geometry.coordinates,
        trailName: feature.properties.trailName,
        trailDescription: feature.properties.trailDescription,
      });

      // Auto-hide callout after 5 seconds
      setTimeout(() => {
        setSelectedMarker(null);
      }, 5000);
    }
  }, []);

  const handleCalloutPress = useCallback(() => {
    setSelectedMarker(null);
  }, []);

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
        onPress={handleMarkerPress}
      >
        <Mapbox.SymbolLayer
          id="all-trail-markers-layer"
          style={{
            iconImage: ['get', 'iconType'],
            // Scale factor for 400x400 PNG icons to achieve ~5-35px display sizes
            // zoom 12: 5px / 400 = 0.0125, zoom 18: 35px / 400 = 0.0875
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

      {/* Single callout MarkerView - only shown when a marker is selected */}
      {selectedMarker && (
        <Mapbox.MarkerView
          id="selected-marker-callout"
          coordinate={selectedMarker.coordinates}
          anchor={{ x: 0.5, y: 1.2 }}
        >
          <TouchableOpacity
            style={styles.callout}
            onPress={handleCalloutPress}
            activeOpacity={0.9}
          >
            <Text style={styles.calloutTitle}>{selectedMarker.trailName}</Text>
            {selectedMarker.trailDescription ? (
              <Text style={styles.calloutDescription}>
                {selectedMarker.trailDescription}
              </Text>
            ) : null}
          </TouchableOpacity>
        </Mapbox.MarkerView>
      )}
    </>
  );
});

const styles = StyleSheet.create({
  callout: {
    backgroundColor: '#FFFFFF',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    minWidth: 175,
    maxWidth: 250,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  calloutTitle: {
    fontWeight: '700',
    fontSize: 15,
    color: '#2E3A52',
    letterSpacing: 0.2,
  },
  calloutDescription: {
    fontSize: 13,
    color: '#6B7280',
    marginTop: 4,
    lineHeight: 18,
  },
});

export default AllTrailMarkers;

