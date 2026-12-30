import { useId, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { Circle, ClipPath, Defs, G, Path, Rect } from 'react-native-svg';
import { colors } from '../../theme';
import { getProfilePath, getProfileTop } from '../../utils/routeShape';
import type { SteepSection } from '../../utils/trails';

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
}: Props) {
  const [width, setWidth] = useState(0);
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

  return (
    <View accessible accessibilityLabel={`Elevation. ${start} m. ${end} m.`}>
      <View
        style={{ height: totalHeight }}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      >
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
                  cy={getProfileTop(
                    position * width,
                    position * width,
                    heights,
                    width,
                    height,
                    STROKE_WIDTH
                  )}
                  r={POSITION_RADIUS}
                  fill={colors.blue}
                  stroke={colors.white}
                  strokeWidth={POSITION_EDGE}
                />
              )}
            </G>
          </Svg>
        )}
      </View>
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
