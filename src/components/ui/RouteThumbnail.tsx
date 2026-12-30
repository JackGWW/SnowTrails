import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '../../theme';
import type { LatLng } from '../../types';
import { MAP_CONFIG } from '../../utils/mapConfig';
import { getRoutePaths } from '../../utils/routeShape';

const PADDING = 11;
const LINE = { fill: 'none', strokeLinejoin: 'round', strokeLinecap: 'round' } as const;

interface Props {
  route: LatLng[];
  size: number;
  /** The parts of the route in the colours of its trails. Without them, it is in the user's blue. */
  sections?: { points: LatLng[]; color: string }[];
}

/** A small picture of a route's shape, turned the same way as the map. */
export default function RouteThumbnail({ route, size, sections }: Props) {
  const parts = sections ?? [{ points: route, color: colors.blue }];
  const paths = getRoutePaths(
    parts.map(({ points }) => points),
    size,
    PADDING,
    MAP_CONFIG.defaultHeading
  );

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      {paths && (
        <Svg width={size} height={size}>
          {paths.map((path, i) => (
            <Path key={i} {...LINE} d={path} stroke={colors.white} strokeWidth={6.5} />
          ))}
          {paths.map((path, i) => (
            <Path key={i} {...LINE} d={path} stroke={parts[i]!.color} strokeWidth={3.2} />
          ))}
        </Svg>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderRadius: 12,
    overflow: 'hidden',
    backgroundColor: colors.woods,
  },
});
