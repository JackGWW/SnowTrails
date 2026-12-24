import { useId, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Svg, { ClipPath, Defs, G, Path, Rect } from 'react-native-svg';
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

interface Props {
  /** Heights in metres, evenly spaced along the route. */
  heights: number[];
  color: string;
  startLabel: string;
  endLabel: string;
  height?: number;
  /** Shaded, and marked with one chevron, or two if very steep, like on the map. */
  steepSections?: SteepSection[];
}

/** The shape of the hill along a trail or route. */
export default function ElevationChart({
  heights,
  color,
  startLabel,
  endLabel,
  height = 72,
  steepSections = [],
}: Props) {
  const [width, setWidth] = useState(0);
  const clipId = useId();
  const line = getProfilePath(heights, width, height, STROKE_WIDTH);
  const area = `${line} L${width} ${height} L0 ${height} Z`;
  const start = `${startLabel}, ${Math.round(heights[0]!)}`;
  const end = `${endLabel}, ${Math.round(heights[heights.length - 1]!)}`;
  const top = steepSections.length > 0 ? CHEVRON_SPACE : 0;

  return (
    <View accessible accessibilityLabel={`Elevation. ${start} m. ${end} m.`}>
      <View
        style={{ height: height + top }}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
      >
        {width > 0 && (
          <Svg width={width} height={height + top}>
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
              {steepSections.map((section) => {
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
            </G>
          </Svg>
        )}
      </View>
      <View style={styles.labels}>
        <Text style={styles.label} maxFontSizeMultiplier={1.4}>
          {start}m
        </Text>
        <Text style={styles.label} maxFontSizeMultiplier={1.4}>
          {end}m
        </Text>
      </View>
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
