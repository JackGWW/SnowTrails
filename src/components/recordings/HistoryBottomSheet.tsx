import { useEffect, useState, type ComponentProps } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  Dimensions,
  Alert,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { GestureHandlerRootView, GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  interpolate,
  Easing,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { colors, fonts, SHEET_RADIUS, shadows } from '../../theme';
import type { HistoryViewMode, LatLng, Recording, RecordingSummary } from '../../types';
import { formatRecordingDate } from '../../utils/formatters';
import { measureLine } from '../../utils/geo';
import { getHeights, trimToHeights } from '../../utils/routeShape';
import { Button, ElevationChart, IconButton, SheetHeader, StatsRow } from '../ui';
import RecordingListItem from './RecordingListItem';
import { toStats } from './recordingStats';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

// Used until the details have been measured.
const ESTIMATED_DETAIL_HEIGHT = 300;
const SHEET_PADDING_TOP = 8;
const LIST_SCREEN_FRACTION = 0.62;

// Timing config for smooth animations without bounce
const TIMING_CONFIG = {
  duration: 300,
  easing: Easing.out(Easing.cubic),
};

// Gesture thresholds for dismissing the sheet
const DISMISS_THRESHOLD = 80; // Distance in pixels to trigger dismiss
const DISMISS_VELOCITY = 500; // Velocity threshold to trigger dismiss

interface Props {
  viewMode: HistoryViewMode;
  recordings: RecordingSummary[];
  isImporting: boolean;
  selectedRecording: Recording | null;
  onClose: () => void;
  onSelectRecording: (id: string) => void;
  onBackToList: () => void;
  onDelete: (id: string) => void;
  onAddAsOverlay: (recording: Recording) => void;
  onDetailHeightChange: (height: number) => void;
  /** Shows where on the map a place on the chart is. */
  onExplore: (spot: LatLng | null) => void;
}

function HistoryBottomSheet({
  viewMode,
  recordings,
  isImporting,
  selectedRecording,
  onClose,
  onSelectRecording,
  onBackToList,
  onDelete,
  onAddAsOverlay,
  onDetailHeightChange,
  onExplore,
}: Props) {
  const [detailContentHeight, setDetailContentHeight] = useState(ESTIMATED_DETAIL_HEIGHT);
  const heights = selectedRecording && getHeights(selectedRecording.coordinates);
  const line = measureLine(trimToHeights(selectedRecording?.coordinates ?? []));

  // Sheet heights
  const LIST_HEIGHT = SCREEN_HEIGHT * LIST_SCREEN_FRACTION;
  const DETAIL_HEIGHT = SHEET_PADDING_TOP + detailContentHeight;

  // Keeps showing the last content while the sheet slides out, then becomes hidden.
  const [displayMode, setDisplayMode] = useState(viewMode);
  if (viewMode !== 'hidden' && displayMode !== viewMode) setDisplayMode(viewMode);

  // 0 = on screen, 1 = off the bottom of it
  const progress = useSharedValue(1);
  const sheetHeight = useSharedValue(LIST_HEIGHT);
  // 0 = list, 1 = detail
  const contentProgress = useSharedValue(0);
  // How far down the user has dragged the sheet
  const dragY = useSharedValue(0);

  useEffect(() => {
    if (viewMode === 'hidden') {
      progress.set(
        withTiming(1, TIMING_CONFIG, (finished) => {
          if (finished) scheduleOnRN(setDisplayMode, 'hidden');
        })
      );
      return;
    }
    const isDetail = viewMode === 'detail';
    dragY.set(0);
    progress.set(withTiming(0, TIMING_CONFIG));
    sheetHeight.set(withTiming(isDetail ? DETAIL_HEIGHT : LIST_HEIGHT, TIMING_CONFIG));
    contentProgress.set(withTiming(isDetail ? 1 : 0, TIMING_CONFIG));
  }, [viewMode, DETAIL_HEIGHT, LIST_HEIGHT, progress, sheetHeight, contentProgress, dragY]);

  // Pan gesture for swipe-to-dismiss
  const panGesture = usePanGesture({
    onUpdate: (event) => {
      'worklet';
      // Only allow dragging down (positive translationY)
      dragY.set(Math.max(0, event.translationY));
    },
    onDeactivate: (event) => {
      'worklet';
      const shouldDismiss =
        dragY.get() > DISMISS_THRESHOLD || event.velocityY > DISMISS_VELOCITY;

      if (shouldDismiss) {
        // Animate to dismissed position, then call onClose
        dragY.set(
          withTiming(sheetHeight.get(), { duration: 200 }, () => {
            scheduleOnRN(onClose);
          })
        );
      } else {
        // Animate back to original position
        dragY.set(withTiming(0, { duration: 200 }));
      }
    },
  });

  // Animated style for sheet position and height
  const animatedStyle = useAnimatedStyle(() => {
    const translateY = interpolate(
      progress.get(),
      [0, 1],
      [0, sheetHeight.get()]
    );
    return {
      height: sheetHeight.get(),
      transform: [{ translateY: translateY + dragY.get() }],
    };
  });
  
  // Detail view fade animation (list no longer uses opacity to avoid Android elevation flicker)
  const detailAnimatedStyle = useAnimatedStyle(() => {
    const opacity = interpolate(
      contentProgress.get(),
      [0, 0.5, 1],
      [0, 0, 1]
    );
    const translateY = interpolate(
      contentProgress.get(),
      [0, 1],
      [20, 0]
    );
    return {
      opacity,
      transform: [{ translateY }],
    };
  });

  const handleDelete: ComponentProps<typeof RecordingListItem>['onDelete'] = (
    recording,
    animateOut
  ) => {
    Alert.alert(
      'Delete Recording',
      'Delete this recording? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            animateOut(() => onDelete(recording.id));
          },
        },
      ]
    );
  };

  // Don't render when fully hidden (after exit animation completes)
  if (displayMode === 'hidden') {
    return null;
  }

  const isVisible = viewMode !== 'hidden';

  return (
    <GestureHandlerRootView
      style={styles.gestureRoot}
      pointerEvents={isVisible ? 'auto' : 'none'}
    >
      <Animated.View
        style={[
          styles.sheet,
          animatedStyle,
        ]}
      >
        {/* List content - only rendered when in LIST mode to avoid Android elevation flicker */}
        {displayMode === 'list' && (
          <View style={styles.contentContainer}>
            <GestureDetector gesture={panGesture}>
              <View style={styles.header}>
                <View style={styles.dragHandle} />
                <SheetHeader title="History" onClose={onClose} />
              </View>
            </GestureDetector>

            <FlatList
              data={recordings}
              keyExtractor={(item) => item.id}
              renderItem={({ item }) => (
                <RecordingListItem
                  recording={item}
                  onPress={() => onSelectRecording(item.id)}
                  onDelete={handleDelete}
                />
              )}
              contentContainerStyle={recordings.length === 0 && styles.emptyList}
              style={styles.list}
              ItemSeparatorComponent={Separator}
              ListEmptyComponent={
                <View style={styles.emptyState}>
                  <Ionicons name="footsteps-outline" size={40} color={colors.faint} />
                  <Text style={styles.emptyTitle}>
                    {isImporting ? 'Loading your recordings' : 'No recordings yet'}
                  </Text>
                  <Text style={styles.emptyText}>
                    {isImporting ? 'This can take a moment.' : 'Record a route and it will appear here.'}
                  </Text>
                </View>
              }
              ListFooterComponent={<View style={styles.footer} />}
            />
          </View>
        )}

        {/* Detail content */}
        {displayMode === 'detail' && selectedRecording && (
          <Animated.View
            style={[
              styles.detailContainer,
              detailAnimatedStyle,
            ]}
            onLayout={(event) => {
              const { height } = event.nativeEvent.layout;
              if (height > 0 && Math.abs(height - detailContentHeight) > 1) {
                setDetailContentHeight(height);
              }
              onDetailHeightChange(height + SHEET_PADDING_TOP);
            }}
          >
            <View style={styles.detailHeader}>
              <IconButton icon="chevron-back" label="Back to history" onPress={onBackToList} />
              <View style={styles.detailTitle}>
                <Text style={styles.detailName} numberOfLines={1} accessibilityRole="header">
                  {selectedRecording.name}
                </Text>
                <Text style={styles.detailDate}>{formatRecordingDate(selectedRecording.date)}</Text>
              </View>
            </View>

            <StatsRow stats={toStats(selectedRecording.stats)} />
            {heights && (
              <ElevationChart
                key={selectedRecording.id}
                heights={heights}
                color={colors.blue}
                startLabel="Start"
                endLabel="End"
                explore={{
                  chart: 'recording',
                  length: selectedRecording.stats.distance,
                  onMove: (fraction) =>
                    onExplore(fraction === null ? null : line.getPointAt(fraction)),
                }}
              />
            )}
            <Button
              label="Show on map"
              icon="layers-outline"
              variant="secondary"
              onPress={() => onAddAsOverlay(selectedRecording)}
            />
          </Animated.View>
        )}
      </Animated.View>
    </GestureHandlerRootView>
  );
}

const Separator = () => <View style={styles.separator} />;

const styles = StyleSheet.create({
  gestureRoot: {
    ...StyleSheet.absoluteFill,
    zIndex: 100,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: colors.white,
    borderTopLeftRadius: SHEET_RADIUS,
    borderTopRightRadius: SHEET_RADIUS,
    paddingTop: SHEET_PADDING_TOP,
    boxShadow: shadows.sheet,
  },
  contentContainer: {
    flex: 1,
  },
  header: {
    paddingHorizontal: 20,
    paddingBottom: 8,
  },
  dragHandle: {
    width: 36,
    height: 5,
    marginBottom: 6,
    alignSelf: 'center',
    borderRadius: 2.5,
    backgroundColor: colors.line,
  },
  list: {
    flex: 1,
  },
  separator: {
    height: 1,
    marginHorizontal: 20,
    backgroundColor: colors.line,
  },
  footer: {
    height: 16,
  },
  emptyList: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  emptyState: {
    padding: 32,
    alignItems: 'center',
  },
  emptyTitle: {
    marginTop: 12,
    fontFamily: fonts.bold,
    fontSize: 20,
    color: colors.ink,
  },
  emptyText: {
    marginTop: 4,
    fontSize: 16,
    color: colors.slate,
    textAlign: 'center',
  },
  detailContainer: {
    paddingTop: 10,
    paddingHorizontal: 20,
    paddingBottom: 16,
    gap: 14,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  detailTitle: {
    flex: 1,
  },
  detailName: {
    fontFamily: fonts.bold,
    fontSize: 23,
    color: colors.ink,
  },
  detailDate: {
    fontSize: 14,
    color: colors.slate,
  },
});

export default HistoryBottomSheet;
