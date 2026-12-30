import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts } from '../../theme';
import type { SuggestedRoute } from '../../utils/trailNetwork';
import { getTrailColor } from '../../utils/trails';
import { buildWalk, getLine, getTrailSections } from '../../utils/walk';
import { formatKilometers, formatWalkingTime, LEVEL_NAMES } from '../../utils/walkText';
import { RouteThumbnail } from '../ui';
import LevelMark from './LevelMark';

const THUMBNAIL_SIZE = 72;

interface Props {
  route: SuggestedRoute;
  onPress: () => void;
}

export default function RouteRow({ route, onPress }: Props) {
  const walk = buildWalk(route.steps);
  const facts = [
    LEVEL_NAMES[route.level],
    formatWalkingTime(walk.seconds),
    formatKilometers(walk.length),
  ];

  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${route.name}. ${facts.join(', ')}`}
      ph-label={`Route ${route.id}`}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <RouteThumbnail
        route={walk.points}
        size={THUMBNAIL_SIZE}
        sections={getTrailSections(walk).map(({ trailId, start, end }) => ({
          points: getLine(walk, start, end),
          color: getTrailColor(trailId),
        }))}
      />
      <View style={styles.text}>
        <Text style={styles.name}>{route.name}</Text>
        <View style={styles.facts}>
          <LevelMark level={route.level} />
          <Text style={styles.fact}>{facts.join(' · ')}</Text>
        </View>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  pressed: {
    backgroundColor: colors.frost,
  },
  text: {
    flex: 1,
    gap: 4,
  },
  name: {
    fontFamily: fonts.bold,
    fontSize: 19,
    color: colors.ink,
  },
  facts: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  fact: {
    flexShrink: 1,
    fontSize: 16,
    color: colors.body,
  },
});
