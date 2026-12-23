import { StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { colors } from '../../theme';
import type { LatLng } from '../../types';
import { MAP_CONFIG } from '../../utils/mapConfig';
import { getRoutePath } from '../../utils/routeShape';

const PADDING = 11;

/** A small picture of a route's shape, turned the same way as the map. */
export default function RouteThumbnail({ route, size }: { route: LatLng[]; size: number }) {
  const path = getRoutePath(route, size, PADDING, MAP_CONFIG.defaultHeading);
  const line = {
    d: path ?? undefined,
    fill: 'none',
    strokeLinejoin: 'round',
    strokeLinecap: 'round',
  } as const;

  return (
    <View style={[styles.container, { width: size, height: size }]}>
      {path && (
        <Svg width={size} height={size}>
          <Path {...line} stroke={colors.white} strokeWidth={6.5} />
          <Path {...line} stroke={colors.blue} strokeWidth={3.2} />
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
