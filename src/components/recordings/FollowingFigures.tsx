import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Pressable, ScrollView, StyleSheet, View, type ScrollViewInstance } from 'react-native';
import { getCurrentLeg, getMetersLeft, hasArrived, type Line } from '../../services/RouteGuide';
import { colors } from '../../theme';
import type { LatLng } from '../../types';
import { formatDistance } from '../../utils/formatters';
import { getPointAt, getSecondsLeft, getSteepFractions, getWalkHeights } from '../../utils/walk';
import { formatArrival, formatWalkingTime } from '../../utils/walkText';
import { ElevationChart, StatsRow } from '../ui';
import type { Stat } from '../ui/StatsRow';

const PANEL_PADDING = 20;
const CLOCK_INTERVAL_MS = 15_000;

function getStatsLeft(line: Line, now: number): Stat[] {
  // The way to the route comes before the route itself.
  const legs = [...new Set([getCurrentLeg(line), line])];
  const meters = legs.reduce((sum, leg) => sum + getMetersLeft(leg), 0);
  const seconds = hasArrived(line)
    ? 0
    : legs.reduce((sum, { walk, progress }) => sum + getSecondsLeft(walk, progress.distance), 0);
  return [
    { label: 'To go', value: formatDistance(meters), unit: 'km' },
    { label: 'Time left', value: seconds === 0 ? '0min' : formatWalkingTime(seconds) },
    { label: 'Back by', value: formatArrival(now + seconds * 1000) },
  ];
}

interface Props {
  line: Line;
  /** The figures of the recording so far. */
  stats: Stat[];
  /** What the panel says above the figures, for either page. */
  renderStatus: (isLeftShown: boolean) => ReactNode;
  onExplore: (spot: LatLng | null) => void;
}

/** What is done, and with a swipe what is still to go, for someone who is following a route. */
export default function FollowingFigures({ line, stats, renderStatus, onExplore }: Props) {
  const pagesRef = useRef<ScrollViewInstance>(null);
  const [width, setWidth] = useState(0);
  const [page, setPage] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const interval = setInterval(() => setNow(Date.now()), CLOCK_INTERVAL_MS);
    return () => clearInterval(interval);
  }, []);

  const flip = () => {
    pagesRef.current?.scrollTo({ x: page === 0 ? width : 0 });
    setPage(1 - page);
  };

  return (
    <>
      <View style={styles.header}>
        {renderStatus(page === 1)}
        <Pressable
          onPress={flip}
          accessibilityRole="button"
          accessibilityLabel={page === 0 ? 'Show what is still to go' : 'Show what is done'}
          hitSlop={16}
          style={styles.dots}
        >
          {[0, 1].map((i) => (
            <View key={i} style={[styles.dot, i === page && styles.currentDot]} />
          ))}
        </Pressable>
      </View>
      <ScrollView
        ref={pagesRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        style={styles.pages}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        onMomentumScrollEnd={({ nativeEvent }) =>
          setPage(width > 0 ? Math.round(nativeEvent.contentOffset.x / width) : 0)
        }
      >
        {[stats, getStatsLeft(line, now)].map((figures, i) => (
          <View
            key={i}
            style={[styles.page, { width }]}
            accessibilityElementsHidden={i !== page}
            importantForAccessibility={i === page ? 'auto' : 'no-hide-descendants'}
          >
            <StatsRow stats={figures} size="large" />
          </View>
        ))}
      </ScrollView>
      <View style={styles.chart}>
        <ElevationChart
          heights={getWalkHeights(line.walk)}
          color={colors.slate}
          height={38}
          steepSections={getSteepFractions(line.walk)}
          hasChevrons={false}
          position={line.progress.distance / line.walk.length}
          explore={{
            chart: 'following',
            length: line.walk.length,
            onMove: (fraction) =>
              onExplore(fraction === null ? null : getPointAt(line.walk, fraction * line.walk.length)),
          }}
        />
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
  },
  dots: {
    paddingTop: 5,
    flexDirection: 'row',
    gap: 6,
  },
  dot: {
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: colors.outline,
  },
  currentDot: {
    backgroundColor: colors.ink,
  },
  /** As wide as the panel, so that the figures slide off its edge. */
  pages: {
    marginHorizontal: -PANEL_PADDING,
    flexGrow: 0,
  },
  page: {
    paddingHorizontal: PANEL_PADDING,
  },
  chart: {
    marginTop: 10,
  },
});
