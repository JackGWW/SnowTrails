import { useId, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from 'react-native-svg';
import { track, type TelemetryEvents } from '../../services/telemetry';
import { colors, fonts } from '../../theme';
import { getHeightAt, getProfilePath, getProfileTop } from '../../utils/routeShape';
import type { SteepSection } from '../../utils/trails';
import { formatWalkingDistance } from '../../utils/walkText';

const STROKE_WIDTH = 3;
/** Room above the line for the chevrons. */
const CHEVRON_SPACE = 14;
/** Keeps chevrons at either end inside the chart. */
const CHEVRON_MARGIN = 7;
const CHEVRON = 'M-2 -4 2 0 -2 4';
/** From the middle of a chevron down to the line. */
const CHEVRON_HEIGHT = 8.5;
/** From the middle of the mark to either side. */
const CHEVRON_REACH = { single: 5, double: 8 };
/** Chevrons follow the line: tilted up on a climb and down on a drop. */
const CLIMB_ANGLE = -20;
const DROP_ANGLE = 20;
const STRIP_HEIGHT = 7;
/** Between the hill and the strip below it. */
const STRIP_GAP = 3;
const POSITION_RADIUS = 6;
const POSITION_EDGE = 2;
/** Room for the dot above and below the line. */
const POSITION_SPACE = POSITION_RADIUS + POSITION_EDGE / 2;
/** Sideways, before it counts as dragging along the chart. Further up or down is scrolling. */
const DRAG_START = 6;
const SCROLL_START = 12;
const EXPLORED_DOT = 16;
const CALLOUT_WIDTH = 196;
const CALLOUT_HEIGHT = 30;

interface Props {
  /** Heights in metres, evenly spaced along the route. */
  heights: number[];
  color: string;
  /** Left out where there is no room for the heights below the chart. */
  startLabel?: string;
  endLabel?: string;
  height?: number;
  /** Shaded, and marked with one chevron, or two if very steep, like on the map. */
  steepSections?: SteepSection[];
  /** Without chevrons, the steep parts are only shaded. There can be too many on a long route. */
  hasChevrons?: boolean;
  /** The colours of the trails along the bottom, each from one fraction of the way to another. */
  strip?: { start: number; end: number; color: string }[];
  /** Where the user is, as a fraction of the way. */
  position?: number;
  /** Lets people drag along the chart, to see where on the map each place is. */
  explore?: {
    chart: TelemetryEvents['elevation_explored']['chart'];
    /** Metres. */
    length: number;
    /** Called with a fraction of the way, or null when they let go of a chart with a position. */
    onMove: (fraction: number | null) => void;
  };
}

/** The shape of the hill along a trail or route. */
export default function ElevationChart({
  heights,
  color,
  startLabel,
  endLabel,
  height = 72,
  steepSections = [],
  hasChevrons = true,
  strip = [],
  position,
  explore,
}: Props) {
  const [width, setWidth] = useState(0);
  /** Where along the way they last dragged to. */
  const [explored, setExplored] = useState<number | null>(null);
  const hasTracked = useRef(false);
  const clipId = useId();
  const line = getProfilePath(heights, width, height, STROKE_WIDTH);
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  const start = `${startLabel ?? 'Start'}, ${Math.round(heights[0]!)}`;
  const end = `${endLabel ?? 'End'}, ${Math.round(heights[heights.length - 1]!)}`;
  const marked = hasChevrons ? steepSections : [];
  const top = marked.length > 0 ? CHEVRON_SPACE : position === undefined ? 0 : POSITION_SPACE;
  const bottom =
    strip.length > 0 ? STRIP_GAP + STRIP_HEIGHT : position === undefined ? 0 : POSITION_SPACE;
  const totalHeight = top + height + bottom;

  const getLineTop = (fraction: number) =>
    getProfileTop(fraction * width, fraction * width, heights, width, height, STROKE_WIDTH);
  /** It waits at the start, to show that it can be dragged. A chart with a position has that dot. */
  const dotAt = explored ?? (position === undefined ? 0 : null);

  const handleMove = (x: number) => {
    if (!explore || width === 0) return;
    const fraction = Math.min(1, Math.max(0, x / width));
    setExplored(fraction);
    explore.onMove(fraction);
    if (hasTracked.current) return;
    hasTracked.current = true;
    track('elevation_explored', { chart: explore.chart });
  };
  const drag = usePanGesture({
    testID: 'elevation-chart',
    runOnJS: true,
    enabled: explore !== undefined,
    activeOffsetX: [-DRAG_START, DRAG_START],
    failOffsetY: [-SCROLL_START, SCROLL_START],
    onActivate: ({ x }) => handleMove(x),
    onUpdate: ({ x }) => handleMove(x),
    onFinalize: () => {
      // Otherwise it stays, to look at the map without a finger on the chart.
      if (position === undefined) return;
      setExplored(null);
      explore?.onMove(null);
    },
  });

  return (
    <View
      accessible
      accessibilityLabel={`Elevation. ${start} m. ${end} m.`}
      style={explored !== null && styles.explored}
      onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
    >
      <GestureDetector gesture={drag}>
        <View style={{ height: totalHeight }}>
          {width > 0 && (
            <Svg width={width} height={totalHeight}>
              <Defs>
                <ClipPath id={clipId}>
                  <Path d={area} />
                </ClipPath>
              </Defs>
              <G y={top}>
                <Path d={area} fill={color} opacity={0.18} />
                <G clipPath={`url(#${clipId})`}>
                  {steepSections.map((section) => (
                    <Rect
                      key={section.start}
                      x={section.start * width}
                      width={(section.end - section.start) * width}
                      height={height}
                      fill={color}
                      opacity={section.isVerySteep ? 0.9 : 0.5}
                    />
                  ))}
                </G>
                <Path
                  d={line}
                  fill="none"
                  stroke={color}
                  strokeWidth={STROKE_WIDTH}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
                {marked.map((section) => {
                  const middle = ((section.start + section.end) / 2) * width;
                  const x = Math.min(width - CHEVRON_MARGIN, Math.max(CHEVRON_MARGIN, middle));
                  const reach = CHEVRON_REACH[section.isVerySteep ? 'double' : 'single'];
                  // Clear of the line on both sides, because long trails are drawn very steep.
                  const y = getProfileTop(x - reach, x + reach, heights, width, height, STROKE_WIDTH);
                  return (
                    <G
                      key={section.start}
                      x={x}
                      y={y - CHEVRON_HEIGHT}
                      rotation={section.isDrop ? DROP_ANGLE : CLIMB_ANGLE}
                      fill="none"
                      stroke={colors.ink}
                      strokeWidth={2.2}
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <Path d={CHEVRON} x={section.isVerySteep ? -3 : 0} />
                      {section.isVerySteep && <Path d={CHEVRON} x={3} />}
                    </G>
                  );
                })}
                {strip.map((part) => (
                  <Rect
                    key={part.start}
                    x={part.start * width}
                    y={height + STRIP_GAP}
                    // A hair wider, so that no gaps show between them.
                    width={(part.end - part.start) * width + 0.5}
                    height={STRIP_HEIGHT}
                    fill={part.color}
                  />
                ))}
                {position !== undefined && (
                  <Circle
                    cx={Math.min(width - POSITION_SPACE, Math.max(POSITION_SPACE, position * width))}
                    cy={getLineTop(position)}
                    r={POSITION_RADIUS}
                    fill={colors.blue}
                    stroke={colors.white}
                    strokeWidth={POSITION_EDGE}
                  />
                )}
              </G>
            </Svg>
          )}
          {explore && dotAt !== null && width > 0 && (
            <View style={styles.marks} pointerEvents="none">
              {explored !== null && (
                <>
                  <View
                    style={[styles.mark, { left: explored * width - 1, height: top + height }]}
                  />
                  <View
                    style={[
                      styles.callout,
                      {
                        left: Math.min(
                          width - CALLOUT_WIDTH,
                          Math.max(0, explored * width - CALLOUT_WIDTH / 2)
                        ),
                      },
                    ]}
                  >
                    <Text style={styles.calloutText} numberOfLines={1} maxFontSizeMultiplier={1.1}>
                      {formatWalkingDistance(explored * explore.length)} along,{' '}
                      {Math.round(getHeightAt(heights, explored))}m high
                    </Text>
                  </View>
                </>
              )}
              <View
                style={[
                  styles.dot,
                  {
                    left: dotAt * width - EXPLORED_DOT / 2,
                    top: top + getLineTop(dotAt) - EXPLORED_DOT / 2,
                  },
                ]}
              />
            </View>
          )}
        </View>
      </GestureDetector>
      {startLabel && endLabel && (
        <View style={styles.labels}>
          <Text style={styles.label} maxFontSizeMultiplier={1.4}>
            {start}m
          </Text>
          <Text style={styles.label} maxFontSizeMultiplier={1.4}>
            {end}m
          </Text>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  /** Above its neighbours, because the callout reaches over the one before it. */
  explored: {
    zIndex: 1,
  },
  marks: StyleSheet.absoluteFill,
  mark: {
    position: 'absolute',
    top: 0,
    width: 2,
    backgroundColor: colors.ink,
  },
  dot: {
    position: 'absolute',
    width: EXPLORED_DOT,
    height: EXPLORED_DOT,
    borderRadius: EXPLORED_DOT / 2,
    borderWidth: 2.5,
    borderColor: colors.white,
    backgroundColor: colors.ink,
  },
  callout: {
    position: 'absolute',
    top: -CALLOUT_HEIGHT - 4,
    width: CALLOUT_WIDTH,
    height: CALLOUT_HEIGHT,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.ink,
  },
  calloutText: {
    fontFamily: fonts.bold,
    fontSize: 15,
    fontVariant: ['tabular-nums'],
    color: colors.white,
  },
  labels: {
    marginTop: 4,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  label: {
    fontSize: 13,
    color: colors.slate,
  },
});
