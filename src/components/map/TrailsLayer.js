import React, { useCallback, useState, useImperativeHandle, forwardRef, useRef, useEffect } from 'react';
import { StyleSheet, View, Text, TouchableOpacity, Animated } from 'react-native';
import Mapbox from '@rnmapbox/maps';

// Import consolidated trails GeoJSON
const allTrailsData = require('../../../data/json/all_trails.json');

// Trail line width by zoom level
const LINE_WIDTH = [
  'interpolate',
  ['linear'],
  ['zoom'],
  14, 2,
  16, 3,
  18, 5,
];

// Highlight line width (thicker than regular)
const HIGHLIGHT_LINE_WIDTH = [
  'interpolate',
  ['linear'],
  ['zoom'],
  14, 5,
  16, 7,
  18, 10,
];

/**
 * TrailsLayer - Renders all trails using a single Mapbox ShapeSource with native tap detection.
 * 
 * Features:
 * - Consolidated GeoJSON for efficient rendering
 * - Native Mapbox feature tap detection (no coordinate lookup needed)
 * - Trail highlighting when selected
 * - Callout with pointer connecting to trail
 * 
 * Exposes methods via ref:
 * - clearSelection() - Clear the current trail selection
 */
const TrailsLayer = forwardRef((props, ref) => {
  const [selectedTrail, setSelectedTrail] = useState(null);
  const [calloutPosition, setCalloutPosition] = useState(null);
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const hideTimeoutRef = useRef(null);

  // Cleanup timeout on unmount
  useEffect(() => {
    return () => {
      if (hideTimeoutRef.current) {
        clearTimeout(hideTimeoutRef.current);
      }
    };
  }, []);

  const clearSelectionInternal = useCallback(() => {
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }
    
    Animated.timing(fadeAnim, {
      toValue: 0,
      duration: 150,
      useNativeDriver: true,
    }).start(() => {
      setSelectedTrail(null);
      setCalloutPosition(null);
    });
  }, [fadeAnim]);

  // Expose methods to parent via ref
  useImperativeHandle(ref, () => ({
    clearSelection: () => {
      clearSelectionInternal();
    },
  }), [clearSelectionInternal]);

  const handleTrailPress = useCallback((event) => {
    if (!event.features || event.features.length === 0) return;

    const feature = event.features[0];
    const { trailName, trailDescription, id, color } = feature.properties;

    // Use the tap location for callout positioning (more intuitive than trail midpoint)
    const calloutCoord = [event.coordinates.longitude, event.coordinates.latitude];

    // Clear any existing timeout
    if (hideTimeoutRef.current) {
      clearTimeout(hideTimeoutRef.current);
      hideTimeoutRef.current = null;
    }

    // Stop any in-progress animations to prevent their callbacks from firing
    fadeAnim.stopAnimation();

    // Set the selected trail
    setSelectedTrail({
      id,
      trailName,
      trailDescription,
      color,
    });
    setCalloutPosition(calloutCoord);

    // Reset and animate in
    fadeAnim.setValue(0);
    Animated.timing(fadeAnim, {
      toValue: 1,
      duration: 200,
      useNativeDriver: true,
    }).start();

    // Auto-hide after 6 seconds
    hideTimeoutRef.current = setTimeout(() => {
      clearSelectionInternal();
    }, 6000);
  }, [fadeAnim, clearSelectionInternal]);

  const handleCalloutPress = useCallback(() => {
    clearSelectionInternal();
  }, [clearSelectionInternal]);

  // Create a filter expression for the highlight layer
  const highlightFilter = selectedTrail
    ? ['==', ['get', 'id'], selectedTrail.id]
    : ['==', ['get', 'id'], '__none__'];

  return (
    <>
      {/* Highlight layer source - separate source for proper z-ordering */}
      <Mapbox.ShapeSource
        id="trails-highlight-source"
        shape={allTrailsData}
      >
        <Mapbox.LineLayer
          id="trails-highlight-layer"
          filter={highlightFilter}
          style={{
            lineColor: '#FFFFFF',
            lineWidth: HIGHLIGHT_LINE_WIDTH,
            lineCap: 'round',
            lineJoin: 'round',
            lineOpacity: 0.9,
          }}
        />
      </Mapbox.ShapeSource>

      {/* Main trails layer - all trails rendered as lines */}
      <Mapbox.ShapeSource
        id="all-trails-source"
        shape={allTrailsData}
        onPress={handleTrailPress}
        hitbox={{ width: 20, height: 20 }}
      >
        {/* Solid trail lines - for non-dotted trails */}
        <Mapbox.LineLayer
          id="trails-solid-layer"
          filter={['!=', ['get', 'isDotted'], true]}
          style={{
            lineColor: ['get', 'color'],
            lineWidth: LINE_WIDTH,
            lineCap: 'round',
            lineJoin: 'round',
          }}
        />
        
        {/* Dotted trail lines - for ski trails */}
        <Mapbox.LineLayer
          id="trails-dotted-layer"
          filter={['==', ['get', 'isDotted'], true]}
          style={{
            lineColor: ['get', 'color'],
            lineWidth: LINE_WIDTH,
            lineCap: 'butt',
            lineJoin: 'round',
            lineDasharray: [3, 3],
          }}
        />
      </Mapbox.ShapeSource>

      {/* Callout with pointer */}
      {selectedTrail && calloutPosition && (
        <Mapbox.MarkerView
          id="trail-callout"
          coordinate={calloutPosition}
          anchor={{ x: 0.5, y: 1 }}
          allowOverlap={true}
        >
          <Animated.View style={[styles.calloutContainer, { opacity: fadeAnim }]}>
            <TouchableOpacity
              style={[styles.callout, { borderLeftColor: selectedTrail.color }]}
              onPress={handleCalloutPress}
              activeOpacity={0.9}
            >
              <Text style={styles.calloutTitle}>{selectedTrail.trailName}</Text>
              {selectedTrail.trailDescription ? (
                <Text style={styles.calloutDescription}>
                  {selectedTrail.trailDescription}
                </Text>
              ) : null}
            </TouchableOpacity>
            {/* Pointer triangle */}
            <View style={styles.pointerContainer}>
              <View style={[styles.pointer, { borderTopColor: '#FFFFFF' }]} />
              <View style={[styles.pointerShadow]} />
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
    paddingLeft: 14,
    borderRadius: 12,
    borderLeftWidth: 4,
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

export default TrailsLayer;

