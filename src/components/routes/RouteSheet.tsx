import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import Animated, { Easing, SlideInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { getChosenWalk, type RouteChoice, type RouteStart } from '../../services/RouteGuide';
import { colors, fonts, SCREEN_MARGIN, SHEET_RADIUS, shadows, TOP_MARGIN } from '../../theme';
import type { LatLng } from '../../types';
import { getWalkingName } from '../../utils/trailNetwork';
import { getTrailColor } from '../../utils/trails';
import {
  getMainSections,
  getPointAt,
  getSteepFractions,
  getSteepLength,
  getTrailSections,
  getWalkHeights,
} from '../../utils/walk';
import {
  describeSteepness,
  formatKilometers,
  formatMeters,
  formatWalkingDistance,
  formatWalkingTime,
  getReversedName,
  LEVEL_NAMES,
} from '../../utils/walkText';
import { Button, ElevationChart, StatsRow } from '../ui';
import LevelMark from './LevelMark';

const SCREEN_FRACTION = 0.52;
/** A trail with less than this is only steep for a moment. */
const MIN_VERY_STEEP_METERS = 15;

interface Props {
  choice: RouteChoice;
  /** How they would set off from where they are. Null away from the trails. */
  start: RouteStart | null;
  onBack: () => void;
  onReverse: () => void;
  onStart: () => void;
  onShow: () => void;
  /** Shows where on the map a place on the chart is. */
  onExplore: (spot: LatLng | null) => void;
}

export const useRouteSheetHeight = () => useWindowDimensions().height * SCREEN_FRACTION;

/** Everything about one suggested route, below the map that it is drawn on. */
export default function RouteSheet({
  choice,
  start,
  onBack,
  onReverse,
  onStart,
  onShow,
  onExplore,
}: Props) {
  const insets = useSafeAreaInsets();
  const height = useRouteSheetHeight();
  const { route, isReversed } = choice;
  const walk = getChosenWalk(choice);
  const toFractions = <T extends { start: number; end: number }>(part: T) => ({
    ...part,
    start: part.start / walk.length,
    end: part.end / walk.length,
  });

  return (
    <>
      <View style={[styles.top, { top: insets.top + TOP_MARGIN }]} pointerEvents="box-none">
        <Button
          label="Back"
          icon="arrow-back"
          variant="floating"
          onPress={onBack}
          style={styles.small}
        />
        {!route.isThereAndBack && (
          <Button
            label="Other way round"
            icon="swap-vertical"
            variant="floating"
            onPress={onReverse}
            style={styles.small}
          />
        )}
      </View>

      <Animated.View
        style={[styles.sheet, { height }]}
        entering={SlideInDown.duration(280).easing(Easing.out(Easing.cubic))}
      >
        <ScrollView contentContainerStyle={styles.content}>
          <Text style={styles.name} accessibilityRole="header">
            {isReversed ? getReversedName(route.name) : route.name}
          </Text>
          <View style={styles.level}>
            <LevelMark level={route.level} />
            <Text style={styles.text}>
              {LEVEL_NAMES[route.level]} · {describeSteepness(walk)}
            </Text>
          </View>

          <View style={styles.stats}>
            <StatsRow
              size="small"
              stats={[
                { label: 'Time', value: formatWalkingTime(walk.seconds) },
                { label: 'Distance', value: formatKilometers(walk.length) },
                {
                  label: 'Climb',
                  value: formatMeters(isReversed ? route.descent : route.climb),
                },
              ]}
            />
          </View>
          <ElevationChart
            key={String(isReversed)}
            heights={getWalkHeights(walk)}
            color={colors.slate}
            steepSections={getSteepFractions(walk)}
            hasChevrons={false}
            strip={getTrailSections(walk).map((section) => ({
              ...toFractions(section),
              color: getTrailColor(section.trailId),
            }))}
            explore={{
              chart: 'route',
              length: walk.length,
              onMove: (fraction) =>
                onExplore(fraction === null ? null : getPointAt(walk, fraction * walk.length)),
            }}
          />
          <Text style={[styles.text, styles.description]}>
            {isReversed
              ? 'The same loop backwards. What was a climb is now a descent.'
              : route.description}
          </Text>

          {getMainSections(walk).map(({ trailId, start, end }) => {
            const verySteep = getSteepLength(walk, { isVerySteep: true, start, end });
            return (
              <View key={start} style={styles.trail} accessible>
                <View style={[styles.color, { backgroundColor: getTrailColor(trailId) }]} />
                <View style={styles.trailText}>
                  <Text style={styles.trailName}>{getWalkingName(trailId)}</Text>
                  {verySteep >= MIN_VERY_STEEP_METERS && (
                    <Text style={styles.steep}>Very steep for {formatMeters(verySteep)}</Text>
                  )}
                </View>
                <Text style={styles.text}>{formatWalkingDistance(end - start)}</Text>
              </View>
            );
          })}
        </ScrollView>

        <View style={[styles.footer, { paddingBottom: Math.max(insets.bottom, 16) }]}>
          {start && start.from !== 'start' && (
            <Text style={styles.startNote}>
              {start.from === 'here'
                ? `You’re on this route, with ${formatWalkingDistance(walk.length - start.distance)} to go`
                : `Directions to the start come first: ${formatWalkingTime(start.way.seconds)}`}
            </Text>
          )}
          {start ? (
            <Button label="Start this route" icon="walk" onPress={onStart} />
          ) : (
            <Button label="Show on map" icon="map-outline" onPress={onShow} />
          )}
        </View>
      </Animated.View>
    </>
  );
}

const styles = StyleSheet.create({
  top: {
    position: 'absolute',
    left: SCREEN_MARGIN,
    right: SCREEN_MARGIN,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  small: {
    minHeight: 48,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.white,
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
    boxShadow: shadows.sheet,
  },
  content: {
    paddingTop: 20,
    paddingHorizontal: 20,
    paddingBottom: 12,
  },
  name: {
    fontFamily: fonts.bold,
    fontSize: 27,
    color: colors.ink,
  },
  level: {
    marginTop: 4,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 7,
  },
  text: {
    fontSize: 16,
    color: colors.body,
  },
  stats: {
    marginVertical: 14,
  },
  description: {
    marginTop: 14,
    marginBottom: 16,
    lineHeight: 23,
  },
  trail: {
    paddingVertical: 10,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  color: {
    width: 18,
    height: 8,
    borderRadius: 4,
  },
  trailText: {
    flex: 1,
  },
  trailName: {
    fontSize: 16,
    color: colors.ink,
  },
  steep: {
    fontSize: 14,
    color: colors.slate,
  },
  startNote: {
    marginBottom: 10,
    fontSize: 15,
    textAlign: 'center',
    color: colors.body,
  },
  footer: {
    paddingTop: 12,
    paddingHorizontal: 20,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
});
