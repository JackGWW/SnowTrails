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

/**
 * The bands between the lines, from the summit out. Each group moves as one, because every layer
 * is a bitmap, and redrawing any of them while the map loads would stutter.
 */
const GROUPS = [[0, 1, 2], [3, 4], [5, 6], [7, 8, 9], [10, 11, 12], [13, 14, 15]];

/** Bands are drawn small and scaled up to save memory. The lines cover their edges. */
const BAND_RESOLUTION = 0.5;

const LINE = { width: 1.25, opacity: 0.55 };
/** Every fourth line is heavier, like on a paper map. */
const INDEX_LINE = { width: 2.25, opacity: 1 };
const isIndexLine = (index: number) => index % 4 === 1;

/** How bright the lines are between pulses. */
const RESTING_OPACITY = 0.46;
/** The lines start this much smaller, and need this much more drawn so that no ends show. */
const START_SCALE = 0.94;
const LINE_MARGIN = 1.08;

const SPREAD = { duration: 300, stagger: 45 };
/** The summit is where the logo was, so its lines wait until the logo has mostly gone. */
const SUMMIT_DELAY_MS = 150;
const PULSE = { duration: 1000, stagger: 170 };
const OPENING = { duration: 220, stagger: 38 };

export const SPREAD_MS = SPREAD.duration + SPREAD.stagger * (GROUPS.length - 1);
/** Long enough for one pulse to leave the screen before the next starts. */
export const PULSE_MS = 2200;
export const OPENING_MS = OPENING.duration + OPENING.stagger * (GROUPS.length - 1);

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

/** How far through its part of a staggered animation a group is, from 0 to 1. */
function getProgress(ms: number, group: number, timing: { duration: number; stagger: number }) {
  'worklet';
  return Math.min(1, Math.max(0, (ms - group * timing.stagger) / timing.duration));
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

interface GroupProps {
  group: number;
  screen: { width: number; height: number };
  scale: number;
  clocks: Clocks;
  isStill: boolean;
}

function Bands({ group, screen, scale, clocks, isStill }: GroupProps) {
  const style = useAnimatedStyle(() => ({
    opacity: 1 - getProgress(clocks.opening.get(), isStill ? 0 : group, OPENING),
  }));

  const visible = getVisibleBox(screen, scale, 1.02);
  const bands = GROUPS[group]!;
  const outermost = contours[bands.at(-1)!];

  return (
    <Animated.View style={[styles.origin, style]}>
      <Drawing
        box={outermost ? intersect(outermost, visible) : visible}
        scale={scale}
        resolution={BAND_RESOLUTION}
      >
        {bands.map((band) => {
          const outside = contours[band]?.path ?? toRectPath(visible);
          const inside = contours[band - 1]?.path ?? '';
          const color = mixColors(colors.splash, colors.splashDeep, band / contours.length);
          return (
            <Path
              key={band}
              d={outside + inside}
              fill={color}
              fillRule="evenodd"
              // Overlaps its neighbours a little, so that the map doesn't show between them.
              stroke={color}
              strokeWidth={1.5}
            />
          );
        })}
      </Drawing>
    </Animated.View>
  );
}

function Lines({ group, screen, scale, clocks, isStill }: GroupProps) {
  const style = useAnimatedStyle(() => {
    const spreadMs = clocks.spread.get() - (group === 0 ? SUMMIT_DELAY_MS : 0);
    const spread = Easing.out(Easing.cubic)(getProgress(spreadMs, group, SPREAD));
    const pulse = Math.sin(getProgress(clocks.pulse.get(), group, PULSE) * Math.PI) ** 2;
    const opening = getProgress(clocks.opening.get(), isStill ? 0 : group, OPENING);
    return {
      opacity: spread * interpolate(pulse, [0, 1], [RESTING_OPACITY, 1]) * (1 - opening),
      transform: [{ scale: interpolate(spread, [0, 1], [START_SCALE, 1]) }],
    };
  });

  const lines = GROUPS[group]!.flatMap((index) => {
    const contour = contours[index];
    return contour ? [{ index, contour }] : [];
  });
  const outermost = lines.at(-1)!.contour;
  const padding = INDEX_LINE.width;
  const box = intersect(
    {
      left: outermost.left - padding,
      top: outermost.top - padding,
      right: outermost.right + padding,
      bottom: outermost.bottom + padding,
    },
    getVisibleBox(screen, scale, LINE_MARGIN)
  );

  return (
    <Animated.View style={[styles.origin, style]}>
      <Drawing box={box} scale={scale}>
        {lines.map(({ index, contour }) => {
          const line = isIndexLine(index) ? INDEX_LINE : LINE;
          return (
            <Path
              key={index}
              d={contour.path}
              fill="none"
              stroke={colors.white}
              strokeWidth={line.width}
              strokeOpacity={line.opacity}
            />
          );
        })}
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

/** A hill of contour lines around the middle of the screen, which opens from the summit out. */
export default function ContourLayers({ screen, clocks, isStill }: Props) {
  const scale = Math.max(screen.width / ARTBOARD.width, screen.height / ARTBOARD.height);

  return (
    <View style={styles.origin}>
      {GROUPS.map((_, group) => (
        <Bands key={group} {...{ group, screen, scale, clocks, isStill }} />
      ))}
      {GROUPS.map((_, group) => (
        <Lines key={group} {...{ group, screen, scale, clocks, isStill }} />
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
