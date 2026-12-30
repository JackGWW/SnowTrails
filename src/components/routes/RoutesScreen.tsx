import { useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, Text, View, type ScrollViewInstance } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { track } from '../../services/telemetry';
import { colors, fonts } from '../../theme';
import {
  getPlace,
  routes,
  type RouteLevel,
  type SuggestedRoute,
} from '../../utils/trailNetwork';
import { buildWalk } from '../../utils/walk';
import { getWalkingMinutes, LEVEL_NAMES } from '../../utils/walkText';
import LevelMark from './LevelMark';
import PlaceSheet from './PlaceSheet';
import RouteRow from './RouteRow';

const LEVELS: RouteLevel[] = ['easier', 'moderate', 'hard'];
const DEFAULT_PLACE = 'alpine';

const byTime = routes
  .map((route) => ({ route, seconds: buildWalk(route.steps).seconds }))
  .sort((a, b) => a.seconds - b.seconds)
  .map(({ route, seconds }) => ({ route, minutes: getWalkingMinutes(seconds) }));

/** Headings for the list, which also show that it is sorted by time. */
const DURATIONS = [
  { title: 'Under an hour', min: 0, max: 59 },
  { title: '1 to 2 hours', min: 60, max: 120 },
  { title: 'Over 2 hours', min: 121, max: Infinity },
];

const getLevels = (placeId: string) =>
  LEVELS.filter((level) =>
    routes.some((route) => route.placeId === placeId && route.level === level)
  );

/** Suggested routes from one place, the shortest first. */
export default function RoutesScreen({ onOpen }: { onOpen: (route: SuggestedRoute) => void }) {
  const insets = useSafeAreaInsets();
  const listRef = useRef<ScrollViewInstance>(null);
  const [placeId, setPlaceId] = useState(DEFAULT_PLACE);
  const [level, setLevel] = useState<RouteLevel | null>(null);
  const [isPlaceOpen, setIsPlaceOpen] = useState(false);

  const place = getPlace(placeId);
  const levels = getLevels(placeId);
  const shown = byTime.filter(
    ({ route }) => route.placeId === placeId && (level === null || route.level === level)
  );
  const groups = DURATIONS.map(({ title, min, max }) => ({
    title,
    routes: shown.filter(({ minutes }) => minutes >= min && minutes <= max),
  })).filter((group) => group.routes.length > 0);
  const scrollToTop = () => listRef.current?.scrollTo({ y: 0, animated: false });

  const handleLevel = (picked: RouteLevel) => {
    const next = picked === level ? null : picked;
    setLevel(next);
    scrollToTop();
    track('routes_filtered', { level: next });
  };

  const handlePlace = (id: string) => {
    setIsPlaceOpen(false);
    if (id === placeId) return;
    setPlaceId(id);
    // A filter with nothing to pick from isn't shown, so it can't be left on.
    const available = getLevels(id);
    if (level && (available.length === 1 || !available.includes(level))) setLevel(null);
    scrollToTop();
    track('routes_place_chosen', { place: id });
  };

  return (
    <View style={[styles.container, { paddingTop: insets.top }]}>
      <View style={styles.header}>
        <Text style={styles.title} accessibilityRole="header" maxFontSizeMultiplier={1.3}>
          Routes
        </Text>
        <Pressable
          onPress={() => setIsPlaceOpen(true)}
          accessibilityRole="button"
          accessibilityLabel={`Starting from ${place.name}. Change`}
          hitSlop={8}
          style={({ pressed }) => [styles.from, pressed && styles.dimmed]}
        >
          <Text style={styles.fromText} numberOfLines={1} maxFontSizeMultiplier={1.3}>
            From {place.name}
          </Text>
          <Ionicons name="chevron-down" size={18} color={colors.blue} />
        </Pressable>
      </View>

      {levels.length > 1 && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          style={styles.levels}
          contentContainerStyle={styles.levelList}
        >
          {levels.map((option) => {
            const isSelected = option === level;
            return (
              <Pressable
                key={option}
                onPress={() => handleLevel(option)}
                accessibilityRole="button"
                accessibilityLabel={LEVEL_NAMES[option]}
                accessibilityState={{ selected: isSelected }}
                style={({ pressed }) => [
                  styles.level,
                  pressed && styles.levelPressed,
                  isSelected && styles.levelSelected,
                ]}
              >
                <LevelMark level={option} color={isSelected ? colors.white : undefined} />
                <Text
                  style={[styles.levelText, isSelected && styles.levelTextSelected]}
                  maxFontSizeMultiplier={1.3}
                >
                  {LEVEL_NAMES[option]}
                </Text>
              </Pressable>
            );
          })}
        </ScrollView>
      )}

      <ScrollView ref={listRef} contentContainerStyle={styles.list}>
        {groups.map((group) => (
          <View key={group.title}>
            <Text style={styles.duration} accessibilityRole="header">
              {group.title}
            </Text>
            {group.routes.map(({ route }) => (
              <View key={route.id} style={styles.item}>
                <RouteRow route={route} onPress={() => onOpen(route)} />
              </View>
            ))}
          </View>
        ))}
      </ScrollView>

      <PlaceSheet
        isOpen={isPlaceOpen}
        selectedId={placeId}
        onSelect={handlePlace}
        onClose={() => setIsPlaceOpen(false)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.white,
  },
  header: {
    paddingTop: 12,
    paddingBottom: 10,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  title: {
    fontFamily: fonts.bold,
    fontSize: 32,
    color: colors.ink,
  },
  from: {
    minHeight: 44,
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
  },
  dimmed: {
    opacity: 0.6,
  },
  fromText: {
    flexShrink: 1,
    fontSize: 17,
    fontWeight: '600',
    color: colors.blue,
  },
  levels: {
    flexGrow: 0,
    flexShrink: 0,
    marginBottom: 12,
  },
  levelList: {
    paddingHorizontal: 20,
    gap: 8,
  },
  level: {
    minHeight: 44,
    paddingHorizontal: 15,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
    backgroundColor: colors.frost,
  },
  levelPressed: {
    backgroundColor: colors.frostPressed,
  },
  levelSelected: {
    backgroundColor: colors.ink,
  },
  levelText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.ink,
  },
  levelTextSelected: {
    color: colors.white,
  },
  list: {
    paddingBottom: 20,
  },
  duration: {
    paddingTop: 14,
    paddingBottom: 8,
    paddingHorizontal: 20,
    fontSize: 15,
    fontWeight: '600',
    color: colors.slate,
  },
  item: {
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
});
