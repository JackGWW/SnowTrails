import { useState } from 'react';
import { StyleSheet, View } from 'react-native';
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
import { track } from '../services/telemetry';
import { clampOffset, getFitScale } from '../utils/zoom';

const MAP_WIDTH = 799;
const MAP_HEIGHT = 507;
const INITIAL_SCALE = 1.3;
const DOUBLE_TAP_SCALE = 3;
const MAX_SCALE = 8;

const trackZoom = (gesture: 'pinch' | 'double-tap', zoom: number) =>
  track('trail_map_zoomed', { gesture, zoom: Math.round(zoom * 10) / 10 });

/** The printed trail map, with pinch, pan and double-tap to zoom. */
export default function StaticMap() {
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const scale = useSharedValue(INITIAL_SCALE);
  const x = useSharedValue(0);
  const y = useSharedValue(0);
  const startScale = useSharedValue(INITIAL_SCALE);

  const minScale = getFitScale(MAP_WIDTH, MAP_HEIGHT, viewport.width, viewport.height);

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
      const isZoomedIn = scale.get() > INITIAL_SCALE * 1.5;
      const target = isZoomedIn ? INITIAL_SCALE : DOUBLE_TAP_SCALE;
      zoomAround(event.x, event.y, target, true);
      scheduleOnRN(trackZoom, 'double-tap', target);
    },
  });

  const gesture = useSimultaneousGestures(pan, pinch, doubleTap);

  const imageStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() }, { translateY: y.get() }, { scale: scale.get() }],
  }));

  return (
    <GestureDetector gesture={gesture}>
      <View
        style={styles.container}
        ph-no-capture // Panning and zooming would each count as a tap.
        onLayout={({ nativeEvent }) => setViewport(nativeEvent.layout)}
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
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  map: {
    width: MAP_WIDTH,
    height: MAP_HEIGHT,
  },
});
