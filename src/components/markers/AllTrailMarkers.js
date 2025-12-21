import React, { useState, useCallback, useImperativeHandle, forwardRef, useRef, useEffect } from 'react';
import { Text, StyleSheet, TouchableOpacity, View, Animated } from 'react-native';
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
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const hideTimeoutRef = useRef(null);

  const clearSelection = useCallback(() => {
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }
    
    Animated.timing(fadeAnim, {
      toValue: 0,
      duration: 150,
      useNativeDriver: true,
    }).start(() => {
      setSelectedMarker(null);
    });
  }, [fadeAnim]);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current);
      }
    };
  }, []);

  const showMarkerCallout = useCallback((trailName, trailDescription, coordinates) => {
    // Clear any existing timeout
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
    }

    setSelectedMarker({
      coordinates,
      trailName,
      trailDescription,
    });

    // Animate in
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 200,
      useNativeDriver: true,
    }).start();

    // Auto-hide after 6 seconds
    hideTimeoutRef.current = setTimeout(() => {
      clearSelection();
    }, 6000);
  }, [fadeAnim, clearSelection]);

  // Expose methods to parent via ref
  useImperativeHandle(ref, () => ({
    showCallout: showMarkerCallout,
    hideCallout: clearSelection,
  }), [showMarkerCallout, clearSelection]);

  const handleMarkerPress = useCallback((event) => {
    if (event.features && event.features.length > 0) {
      const feature = event.features[0];
      showMarkerCallout(
        feature.properties.trailName,
        feature.properties.trailDescription,
        feature.geometry.coordinates
      );
    }
  }, [showMarkerCallout]);

  const handleCalloutPress = useCallback(() => {
    clearSelection();
  }, [clearSelection]);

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
          anchor={{ x: 0.5, y: 1 }}
        >
          <Animated.View style={[styles.calloutContainer, { opacity: fadeAnim }]}>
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
            {/* Pointer triangle */}
            <View style={styles.pointerContainer}>
              <View style={styles.pointer} />
              <View style={styles.pointerShadow} />
            </View>
          </Animated.View>
        </Mapbox.MarkerView>
      )}
    </>
  );
});

const styles = StyleSheet.create({
  calloutContainer: {
    alignItems: 'center',
    marginBottom: 12,
  },
  callout: {
    backgroundColor: '#FFFFFF',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    minWidth: 175,
    maxWidth: 260,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.25,
    shadowRadius: 12,
    elevation: 10,
  },
  calloutTitle: {
    fontWeight: '700',
    fontSize: 16,
    color: '#1a1a2e',
    letterSpacing: 0.3,
  },
  calloutDescription: {
    fontSize: 13,
    color: '#6B7280',
    marginTop: 4,
    lineHeight: 18,
  },
  pointerContainer: {
    alignItems: 'center',
    marginTop: -1,
  },
  pointer: {
    width: 0,
    height: 0,
    borderLeftWidth: 10,
    borderRightWidth: 10,
    borderTopWidth: 10,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: '#FFFFFF',
  },
  pointerShadow: {
    position: 'absolute',
    top: 2,
    width: 0,
    height: 0,
    borderLeftWidth: 10,
    borderRightWidth: 10,
    borderTopWidth: 10,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: 'rgba(0,0,0,0.1)',
    zIndex: -1,
  },
});

export default AllTrailMarkers;

