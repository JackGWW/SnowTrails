import { useState } from 'react';
import { StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import { Image } from 'expo-image';
import {
  GestureDetector,
  usePanGesture,
  usePinchGesture,
  useSimultaneousGestures,
  useTapGesture,
} from 'react-native-gesture-handler';
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useBackButton } from '../hooks';
import { track } from '../services/telemetry';
import { colors, SCREEN_MARGIN, shadows, TOP_MARGIN } from '../theme';
import { clampOffset, getFillScale, getFitScale } from '../utils/zoom';
import { ControlButton } from './map/MapControlButtons';

const MAP_WIDTH = 799;
const MAP_HEIGHT = 507;
const DOUBLE_TAP_ZOOM = 2.3;
const MAX_SCALE = 8;
const BUTTON_ZOOM = 1.6;

const trackZoom = (gesture: 'pinch' | 'double-tap', zoom: number) =>
  track('trail_map_zoomed', { gesture, zoom: Math.round(zoom * 10) / 10 });

/** The printed trail map, over the live one. Zoom with a pinch, a double tap or the buttons. */
export default function StaticMap({ onClose }: { onClose: () => void }) {
  const insets = useSafeAreaInsets();
  useBackButton(true, onClose);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const scale = useSharedValue(1);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const startScale = useSharedValue(1);

  const minScale = getFitScale(MAP_WIDTH, MAP_HEIGHT, viewport.width, viewport.height);
  const fillScale = getFillScale(MAP_WIDTH, MAP_HEIGHT, viewport.width, viewport.height);

  const handleLayout = ({ nativeEvent }: LayoutChangeEvent) => {
    const { width, height } = nativeEvent.layout;
    setViewport({ width, height });
    x.set(0);
    y.set(0);
    scale.set(getFillScale(MAP_WIDTH, MAP_HEIGHT, width, height));
  };

  /** Moves and zooms, keeping the map on screen. Offsets are from the centre of the viewport. */
  const moveTo = (newX: number, newY: number, newScale: number, animated: boolean) => {
    'worklet';
    const clampedX = clampOffset(newX, MAP_WIDTH * newScale, viewport.width);
    const clampedY = clampOffset(newY, MAP_HEIGHT * newScale, viewport.height);
    x.set(animated ? withTiming(clampedX) : clampedX);
    y.set(animated ? withTiming(clampedY) : clampedY);
    scale.set(animated ? withTiming(newScale) : newScale);
  };

  /** Zooms while keeping the point under the user's fingers where it is. */
  const zoomAround = (focalX: number, focalY: number, newScale: number, animated: boolean) => {
    'worklet';
    const ratio = newScale / scale.get();
    const fromCenterX = focalX - viewport.width / 2;
    const fromCenterY = focalY - viewport.height / 2;
    moveTo(
      fromCenterX - (fromCenterX - x.get()) * ratio,
      fromCenterY - (fromCenterY - y.get()) * ratio,
      newScale,
      animated
    );
  };

  const pan = usePanGesture({
    averageTouches: true,
    onUpdate: (event) => {
      'worklet';
      moveTo(x.get() + event.changeX, y.get() + event.changeY, scale.get(), false);
    },
  });

  const pinch = usePinchGesture({
    onActivate: () => {
      'worklet';
      startScale.set(scale.get());
    },
    onUpdate: (event) => {
      'worklet';
      const target = Math.min(MAX_SCALE, Math.max(minScale, startScale.get() * event.scale));
      zoomAround(event.focalX, event.focalY, target, false);
    },
    onDeactivate: () => {
      'worklet';
      scheduleOnRN(trackZoom, 'pinch', scale.get());
    },
  });

  const doubleTap = useTapGesture({
    numberOfTaps: 2,
    onActivate: (event) => {
      'worklet';
      const isZoomedIn = scale.get() > fillScale * 1.5;
      const target = isZoomedIn ? fillScale : fillScale * DOUBLE_TAP_ZOOM;
      zoomAround(event.x, event.y, target, true);
      scheduleOnRN(trackZoom, 'double-tap', target);
    },
  });

  const gesture = useSimultaneousGestures(pan, pinch, doubleTap);

  const imageStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));

  const zoomBy = (factor: number) => {
    const target = Math.min(MAX_SCALE, Math.max(minScale, scale.get() * factor));
    zoomAround(viewport.width / 2, viewport.height / 2, target, true);
  };

  return (
    <View style={styles.container}>
      <GestureDetector gesture={gesture}>
        <View
          style={styles.viewport}
          ph-no-capture // Panning and zooming would each count as a tap.
          onLayout={handleLayout}
        >
          <Animated.View style={imageStyle}>
            <Image
              style={styles.map}
              source={require('../../assets/trailMap.png')}
              // The image is larger than its layout size, so keep the detail for zooming in.
              allowDownscaling={false}
              accessibilityLabel="Trail map"
            />
          </Animated.View>
        </View>
      </GestureDetector>
      <View style={[styles.close, { top: insets.top + TOP_MARGIN }]}>
        <ControlButton label="Close trail map" onPress={onClose}>
          <Ionicons name="close" size={26} color={colors.ink} />
        </ControlButton>
      </View>
      <View style={styles.controls}>
        <ControlButton label="Zoom in" onPress={() => zoomBy(BUTTON_ZOOM)} hasDivider>
          <Ionicons name="add" size={26} color={colors.ink} />
        </ControlButton>
        <ControlButton label="Zoom out" onPress={() => zoomBy(1 / BUTTON_ZOOM)}>
          <Ionicons name="remove" size={26} color={colors.ink} />
        </ControlButton>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    backgroundColor: colors.white,
  },
  viewport: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  map: {
    width: MAP_WIDTH,
    height: MAP_HEIGHT,
  },
  close: {
    position: 'absolute',
    left: SCREEN_MARGIN,
    borderRadius: 12,
    backgroundColor: colors.white,
    boxShadow: shadows.floating,
  },
  controls: {
    position: 'absolute',
    right: SCREEN_MARGIN,
    bottom: SCREEN_MARGIN,
    borderRadius: 12,
    backgroundColor: colors.white,
    boxShadow: shadows.floating,
  },
});
