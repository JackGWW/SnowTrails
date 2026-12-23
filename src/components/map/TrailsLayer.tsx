import { useEffect, useImperativeHandle, useRef, useState, type ComponentProps, type Ref } from 'react';
import { Animated, StyleSheet, Text, TouchableOpacity, useAnimatedValue, View } from 'react-native';
import Mapbox from '@rnmapbox/maps';
import allTrailsJson from '../../../data/json/all_trails.json';
import { track } from '../../services/telemetry';
import { colors } from '../../theme';

type ShapeSourceProps = ComponentProps<typeof Mapbox.ShapeSource>;
type LineStyle = NonNullable<ComponentProps<typeof Mapbox.LineLayer>['style']>;

const allTrails = allTrailsJson as GeoJSON.FeatureCollection;

const FADE_IN_MS = 200;
const FADE_OUT_MS = 150;
const CALLOUT_DURATION_MS = 6000;

// Trail line width by zoom level
const LINE_WIDTH: LineStyle['lineWidth'] = [
  'interpolate',
  ['linear'],
  ['zoom'],
  14, 2,
  16, 3,
  18, 5,
];

// Highlight line width (thicker than regular)
const HIGHLIGHT_LINE_WIDTH: LineStyle['lineWidth'] = [
  'interpolate',
  ['linear'],
  ['zoom'],
  14, 5,
  16, 7,
  18, 10,
];

interface SelectedTrail {
  id: string;
  name: string;
  description: string;
  color: string;
  /** Where it was tapped, as [longitude, latitude]. */
  position: [number, number];
}

export interface TrailsLayerHandle {
  clearSelection(): void;
}

/** Draws every trail. Tapping one highlights it and shows its details for a few seconds. */
function TrailsLayer({ ref }: { ref?: Ref<TrailsLayerHandle> }) {
  const [selected, setSelected] = useState<SelectedTrail | null>(null);
  const opacity = useAnimatedValue(0);
  const hideTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  useEffect(() => () => clearTimeout(hideTimer.current), []);

  const clearSelection = () => {
    clearTimeout(hideTimer.current);
    Animated.timing(opacity, {
      toValue: 0,
      duration: FADE_OUT_MS,
      useNativeDriver: true,
    }).start(({ finished }) => {
      // Tapping another trail interrupts the fade, and that trail should stay selected.
      if (finished) setSelected(null);
    });
  };

  useImperativeHandle(ref, () => ({ clearSelection }));

  const handleTrailPress: ShapeSourceProps['onPress'] = ({ features, coordinates }) => {
    const properties = features[0]?.properties;
    if (!properties) return;
    track('trail_viewed', { trail_id: properties.id, trail_name: properties.trailName });

    clearTimeout(hideTimer.current);
    opacity.stopAnimation();
    setSelected({
      id: properties.id,
      name: properties.trailName,
      description: properties.trailDescription,
      color: properties.color,
      position: [coordinates.longitude, coordinates.latitude],
    });
    opacity.setValue(0);
    Animated.timing(opacity, {
      toValue: 1,
      duration: FADE_IN_MS,
      useNativeDriver: true,
    }).start();
    hideTimer.current = setTimeout(clearSelection, CALLOUT_DURATION_MS);
  };

  return (
    <>
      {/* Highlight layer source - separate source for proper z-ordering */}
      <Mapbox.ShapeSource
        id="trails-highlight-source"
        shape={allTrails}
      >
        <Mapbox.LineLayer
          id="trails-highlight-layer"
          filter={['==', ['get', 'id'], selected?.id ?? '__none__']}
          style={{
            lineColor: colors.white,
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
        shape={allTrails}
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
      {selected && (
        <Mapbox.MarkerView
          id="trail-callout"
          coordinate={selected.position}
          anchor={{ x: 0.5, y: 1 }}
          allowOverlap={true}
        >
          <Animated.View style={[styles.calloutContainer, { opacity }]}>
            <TouchableOpacity
              style={[styles.callout, { borderLeftColor: selected.color }]}
              onPress={clearSelection}
              ph-label="Trail callout"
              activeOpacity={0.9}
            >
              <Text style={styles.calloutTitle}>{selected.name}</Text>
              {selected.description ? (
                <Text style={styles.calloutDescription}>
                  {selected.description}
                </Text>
              ) : null}
            </TouchableOpacity>
            {/* Pointer triangle */}
            <View style={styles.pointerContainer}>
              <View style={[styles.pointer, { borderTopColor: colors.white }]} />
              <View style={[styles.pointerShadow]} />
            </View>
          </Animated.View>
        </Mapbox.MarkerView>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  calloutContainer: {
    alignItems: 'center',
    marginBottom: 12,
  },
  callout: {
    backgroundColor: colors.white,
    paddingVertical: 12,
    paddingHorizontal: 16,
    paddingLeft: 14,
    borderRadius: 12,
    borderLeftWidth: 4,
    minWidth: 175,
    maxWidth: 260,
    shadowColor: colors.black,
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
    borderTopColor: colors.white,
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

