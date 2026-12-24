import { StyleSheet, View } from 'react-native';
import Animated, {
  Easing,
  interpolate,
  useAnimatedStyle,
  type SharedValue,
} from 'react-native-reanimated';
import Svg, { Path } from 'react-native-svg';
import { colors } from '../../theme';
import { mixColors } from '../../utils/color';
import contours from './contours.json';

/** The phone that the contours are drawn for. Larger screens get a larger hill. */
const ARTBOARD = { width: 390, height: 844 };

/** One more than there are lines, for the space around the outermost. */
const BANDS = Array.from({ length: contours.length + 1 }, (_, i) => i);

/** Bands are drawn small and scaled up to save memory. */
const BAND_RESOLUTION = 0.5;

const LINE_WIDTH = 1.4;
/** How bright the first line is between pulses, and how much less each one after it is. */
const RESTING_OPACITY = { first: 0.36, step: 0.035 };
const PULSE_OPACITY = 0.5;
/** The lines start this much smaller, and need this much more drawn so that no ends show. */
const START_SCALE = 0.94;
const LINE_MARGIN = 1.08;

const SPREAD = { duration: 420, stagger: 60 };
const PULSE = { duration: 900, stagger: 170 };
/** Each band turns to snow, and then clears. */
const SNOW = { duration: 200, stagger: 45 };
const CLEARING = { duration: 280, stagger: SNOW.stagger };

export const SPREAD_MS = SPREAD.duration + SPREAD.stagger * (contours.length - 1);
/** Long enough for one pulse to leave the screen before the next starts. */
export const PULSE_MS = 2000;
export const OPENING_MS = SNOW.duration + CLEARING.duration + CLEARING.stagger * (BANDS.length - 1);

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface Clocks {
  /** All in milliseconds since that part of the animation started. */
  spread: SharedValue<number>;
  pulse: SharedValue<number>;
  opening: SharedValue<number>;
}

/** How far through its part of a staggered animation a layer is, from 0 to 1. */
function getProgress(ms: number, index: number, timing: { duration: number; stagger: number }) {
  'worklet';
  return Math.min(1, Math.max(0, (ms - index * timing.stagger) / timing.duration));
}

const getVisibleBox = (screen: { width: number; height: number }, scale: number, margin = 1) => {
  const x = (screen.width / scale / 2) * margin;
  const y = (screen.height / scale / 2) * margin;
  return { left: -x, top: -y, right: x, bottom: y };
};

const intersect = (a: Box, b: Box): Box => ({
  left: Math.max(a.left, b.left),
  top: Math.max(a.top, b.top),
  right: Math.min(a.right, b.right),
  bottom: Math.min(a.bottom, b.bottom),
});

const toRectPath = ({ left, top, right, bottom }: Box) =>
  `M${left} ${top}H${right}V${bottom}H${left}Z`;

/** Draws a part of the hill, `scale` times as large, around the middle of the parent. */
function Drawing({
  box,
  scale,
  resolution = 1,
  children,
}: {
  box: Box;
  scale: number;
  resolution?: number;
  children: React.ReactNode;
}) {
  const width = box.right - box.left;
  const height = box.bottom - box.top;

  return (
    <Svg
      width={width * scale * resolution}
      height={height * scale * resolution}
      viewBox={`${box.left} ${box.top} ${width} ${height}`}
      style={{
        position: 'absolute',
        left: box.left * scale,
        top: box.top * scale,
        transformOrigin: 'top left',
        transform: [{ scale: 1 / resolution }],
      }}
    >
      {children}
    </Svg>
  );
}

interface LayerProps {
  index: number;
  screen: { width: number; height: number };
  scale: number;
  clocks: Clocks;
  isStill: boolean;
}

/** The space between two lines. */
function BandDrawing({
  index,
  screen,
  scale,
  color,
}: Omit<LayerProps, 'clocks' | 'isStill'> & { color: string }) {
  const visible = getVisibleBox(screen, scale, 1.02);
  const outer = contours[index];

  return (
    <Drawing
      box={outer ? intersect(outer, visible) : visible}
      scale={scale}
      resolution={BAND_RESOLUTION}
    >
      <Path
        d={(outer?.path ?? toRectPath(visible)) + (contours[index - 1]?.path ?? '')}
        fill={color}
        fillRule="evenodd"
        // Overlaps its neighbours a little, so that the map doesn't show between them.
        stroke={color}
        strokeWidth={1.5}
      />
    </Drawing>
  );
}

function Band({ index, clocks, isStill, ...props }: LayerProps) {
  const order = isStill ? 0 : index;
  // Behind the snow, so it can go at once when that covers it.
  const blueStyle = useAnimatedStyle(() => ({
    opacity: getProgress(clocks.opening.get(), order, SNOW) < 1 ? 1 : 0,
  }));
  const snowStyle = useAnimatedStyle(() => {
    const opening = clocks.opening.get();
    return {
      opacity:
        getProgress(opening, order, SNOW) *
        (1 - getProgress(opening - SNOW.duration, order, CLEARING)),
    };
  });
  const blue = mixColors(colors.splash, colors.splashDeep, index / contours.length);

  return (
    <>
      <Animated.View style={[styles.origin, blueStyle]}>
        <BandDrawing index={index} {...props} color={blue} />
      </Animated.View>
      <Animated.View style={[styles.origin, snowStyle]}>
        <BandDrawing index={index} {...props} color={colors.splashSnow} />
      </Animated.View>
    </>
  );
}

function Line({ index, screen, scale, clocks, isStill }: LayerProps) {
  const resting = RESTING_OPACITY.first - index * RESTING_OPACITY.step;
  const style = useAnimatedStyle(() => {
    const spread = Easing.out(Easing.cubic)(getProgress(clocks.spread.get(), index, SPREAD));
    const pulse = Math.sin(getProgress(clocks.pulse.get(), index, PULSE) * Math.PI) ** 2;
    const opening = getProgress(clocks.opening.get(), isStill ? 0 : index, SNOW);
    return {
      opacity: spread * (resting + pulse * PULSE_OPACITY) * (1 - opening),
      transform: [{ scale: interpolate(spread, [0, 1], [START_SCALE, 1]) }],
    };
  });

  const contour = contours[index]!;
  const box = intersect(
    {
      left: contour.left - LINE_WIDTH,
      top: contour.top - LINE_WIDTH,
      right: contour.right + LINE_WIDTH,
      bottom: contour.bottom + LINE_WIDTH,
    },
    getVisibleBox(screen, scale, LINE_MARGIN)
  );

  return (
    <Animated.View style={[styles.origin, style]}>
      <Drawing box={box} scale={scale}>
        <Path d={contour.path} fill="none" stroke={colors.white} strokeWidth={LINE_WIDTH} />
      </Drawing>
    </Animated.View>
  );
}

interface Props {
  screen: { width: number; height: number };
  clocks: Clocks;
  /** Opens the hill all at once, for people who prefer less motion. */
  isStill: boolean;
}

/**
 * A hill of contour lines around the snowshoes in the middle of the screen. They pulse outwards while
 * the map loads. Then the hill turns to snow and clears, from the middle out.
 *
 * Every layer is a bitmap that only fades and scales, because redrawing any of them while the map
 * loads would stutter.
 */
export default function ContourLayers({ screen, clocks, isStill }: Props) {
  const scale = Math.max(screen.width / ARTBOARD.width, screen.height / ARTBOARD.height);

  return (
    <View style={styles.origin}>
      {BANDS.map((index) => (
        <Band key={index} {...{ index, screen, scale, clocks, isStill }} />
      ))}
      {contours.map((_, index) => (
        <Line key={index} {...{ index, screen, scale, clocks, isStill }} />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  /** Has no size, so that the drawings are placed and scaled around the middle of the screen. */
  origin: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 0,
    height: 0,
  },
});
