import { useEffect, useState, type ComponentProps } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Dimensions,
  Pressable,
  Alert,
} from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView, GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  interpolate,
  Easing,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { colors } from '../../theme';
import type { HistoryViewMode, Recording, RecordingSummary } from '../../types';
import { formatRecordingDate } from '../../utils/formatters';
import { StatsSummary } from '../map';
import RecordingListItem from './RecordingListItem';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

// Height constants based on component measurements
const DETAIL_HEADER_HEIGHT = 52; // paddingTop (8) + iconButton height (36) + paddingBottom (8)
const DETAIL_STATS_HEIGHT = 60; // Approximate height of compact stats
const SHEET_PADDING_TOP = 8;
const SHEET_PADDING_BOTTOM = 5; // The tab bar below the sheet already covers the safe area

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
}: Props) {
  const insets = useSafeAreaInsets();
  const [detailContentHeight, setDetailContentHeight] = useState(
    DETAIL_HEADER_HEIGHT + DETAIL_STATS_HEIGHT
  );

  // Sheet heights
  const LIST_HEIGHT = SCREEN_HEIGHT * 0.5;
  const DETAIL_HEIGHT = SHEET_PADDING_TOP + detailContentHeight + SHEET_PADDING_BOTTOM;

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
                <View style={styles.headerContent}>
                  <Pressable
                    onPress={onClose}
                    accessibilityRole="button"
                    accessibilityLabel="Close"
                    style={({ pressed }) => [
                      styles.iconButton,
                      pressed && styles.iconButtonPressed,
                    ]}
                  >
                    <Ionicons name="close" size={24} color={colors.ink} />
                  </Pressable>
                  <Text style={styles.title}>Recording History</Text>
                  <View style={styles.headerSpacer} />
                </View>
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
              contentContainerStyle={[
                styles.listContent,
                recordings.length === 0 && styles.emptyList,
              ]}
              style={styles.list}
              showsVerticalScrollIndicator={true}
              ListEmptyComponent={
                <View style={styles.emptyState}>
                  <Ionicons name="time-outline" size={36} color={colors.faint} />
                  <Text style={styles.emptyTitle}>
                    {isImporting ? 'Loading your recordings' : 'No recordings yet'}
                  </Text>
                  <Text style={styles.emptyText}>
                    {isImporting ? 'This can take a moment.' : 'Save a recording to see it here.'}
                  </Text>
                </View>
              }
              ListFooterComponent={<View style={{ height: insets.bottom + 16 }} />}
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
            }}
          >
            <View style={styles.detailHeader}>
              <TouchableOpacity
                onPress={onBackToList}
                style={styles.iconButton}
                accessibilityRole="button"
                accessibilityLabel="Back to history"
              >
                <Ionicons name="chevron-back" size={24} color={colors.ink} />
              </TouchableOpacity>
              <View style={styles.headerTitleContainer}>
                <Text style={styles.headerName} numberOfLines={1}>
                  {selectedRecording.name}
                </Text>
                <Text style={styles.headerDate}>
                  {formatRecordingDate(selectedRecording.date)}
                </Text>
              </View>
              <TouchableOpacity
                onPress={() => onAddAsOverlay(selectedRecording)}
                style={styles.overlayButton}
                accessibilityRole="button"
                accessibilityLabel="Show on map"
              >
                <Ionicons name="layers-outline" size={18} color={colors.overlay} />
              </TouchableOpacity>
            </View>

            <View style={styles.statsContent}>
              <StatsSummary
                {...selectedRecording.stats}
                compact
              />
            </View>
          </Animated.View>
        )}
      </Animated.View>
    </GestureHandlerRootView>
  );
}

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
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 8,
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 10,
  },
  contentContainer: {
    flex: 1,
  },
  header: {
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: colors.border,
  },
  dragHandle: {
    width: 36,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: colors.faint,
    alignSelf: 'center',
    marginTop: 4,
    marginBottom: 8,
  },
  headerContent: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
  },
  iconButton: {
    height: 36,
    width: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.fill,
  },
  iconButtonPressed: {
    backgroundColor: colors.border,
    transform: [{ scale: 0.95 }],
  },
  headerSpacer: {
    width: 36,
  },
  title: {
    flex: 1,
    textAlign: 'center',
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
  },
  list: {
    flex: 1,
  },
  listContent: {
    paddingHorizontal: 8,
    paddingTop: 4,
  },
  emptyList: {
    flexGrow: 1,
    justifyContent: 'center',
  },
  emptyState: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 32,
  },
  emptyTitle: {
    marginTop: 12,
    fontSize: 18,
    fontWeight: '700',
    color: colors.ink,
  },
  emptyText: {
    marginTop: 6,
    fontSize: 14,
    color: colors.muted,
    textAlign: 'center',
  },
  // Detail styles
  detailContainer: {
    // Remove flex: 1 to let content determine height naturally
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 8,
  },
  statsContent: {
    paddingVertical: 12,
    paddingHorizontal: 12,
  },
  headerTitleContainer: {
    flex: 1,
    alignItems: 'center',
    paddingHorizontal: 8,
  },
  headerName: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  headerDate: {
    marginTop: 2,
    fontSize: 12,
    color: colors.muted,
  },
  overlayButton: {
    height: 36,
    width: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#E8F1FA',
  },
});

export default HistoryBottomSheet;
