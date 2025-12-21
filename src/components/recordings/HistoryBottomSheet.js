import React, { useEffect, useCallback, useState } from 'react';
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
import PropTypes from 'prop-types';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView, Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  runOnJS,
  interpolate,
  Easing,
} from 'react-native-reanimated';
import RecordingListItem from './components/RecordingListItem';
import { StatsSummary } from '../map';
import { HistoryViewMode } from '../../utils/constants';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

// Height constants based on component measurements
const DETAIL_HEADER_HEIGHT = 52; // paddingTop (8) + iconButton height (36) + paddingBottom (8)
const DETAIL_STATS_HEIGHT = 60; // Approximate height of compact stats
const SHEET_PADDING_TOP = 8;
const MINIMUM_BOTTOM_PADDING = 5; // Fallback when insets.bottom is 0 (some Android devices)

// Timing config for smooth animations without bounce
const TIMING_CONFIG = {
  duration: 300,
  easing: Easing.out(Easing.cubic),
};

// Gesture thresholds for dismissing the sheet
const DISMISS_THRESHOLD = 80; // Distance in pixels to trigger dismiss
const DISMISS_VELOCITY = 500; // Velocity threshold to trigger dismiss

const formatRecordingDate = (timestamp) => {
  if (!timestamp) return '';
  return new Date(timestamp).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
};

function HistoryBottomSheet({
  viewMode,
  recordings,
  selectedRecording,
  onClose,
  onSelectRecording,
  onBackToList,
  onDelete,
  onAddAsOverlay,
}) {
  const insets = useSafeAreaInsets();
  const [detailContentHeight, setDetailContentHeight] = useState(
    DETAIL_HEADER_HEIGHT + DETAIL_STATS_HEIGHT
  );

  // Sheet heights
  const LIST_HEIGHT = SCREEN_HEIGHT * 0.5;
  const bottomPadding = Math.min(insets.bottom, MINIMUM_BOTTOM_PADDING);
  const DETAIL_HEIGHT = SHEET_PADDING_TOP + detailContentHeight + bottomPadding;

  // Single state to track what content to display (persists during exit animation)
  const [displayMode, setDisplayMode] = useState(
    viewMode !== HistoryViewMode.HIDDEN ? viewMode : HistoryViewMode.LIST
  );

  // Animation progress: 0 = visible, 1 = hidden (off-screen)
  const progress = useSharedValue(viewMode === HistoryViewMode.HIDDEN ? 1 : 0);
  
  // Animated sheet height for smooth transitions between LIST and DETAIL
  const sheetHeight = useSharedValue(
    viewMode === HistoryViewMode.DETAIL ? DETAIL_HEIGHT : LIST_HEIGHT
  );
  
  // Content transition progress: 0 = LIST, 1 = DETAIL
  const contentProgress = useSharedValue(
    viewMode === HistoryViewMode.DETAIL ? 1 : 0
  );
  
  // Drag translation for swipe-to-dismiss gesture
  const dragY = useSharedValue(0);

  // Callback to hide component after exit animation
  const onExitComplete = useCallback(() => {
    setDisplayMode(HistoryViewMode.HIDDEN);
  }, []);

  // Handle view mode changes
  useEffect(() => {
    if (viewMode === HistoryViewMode.HIDDEN) {
      // Animate out, then update displayMode
      progress.value = withTiming(1, TIMING_CONFIG, (finished) => {
        if (finished) {
          runOnJS(onExitComplete)();
        }
      });
    } else {
      // Update displayMode immediately and animate in
      setDisplayMode(viewMode);
      // Reset drag position when opening
      dragY.value = 0;
      progress.value = withTiming(0, TIMING_CONFIG);
      
      // Animate height and content transition
      const targetHeight = viewMode === HistoryViewMode.DETAIL ? DETAIL_HEIGHT : LIST_HEIGHT;
      const targetContentProgress = viewMode === HistoryViewMode.DETAIL ? 1 : 0;
      
      sheetHeight.value = withTiming(targetHeight, TIMING_CONFIG);
      contentProgress.value = withTiming(targetContentProgress, TIMING_CONFIG);
    }
  }, [viewMode, progress, onExitComplete, DETAIL_HEIGHT, LIST_HEIGHT, sheetHeight, contentProgress]);
  
  // Update animated height when detail content height changes
  useEffect(() => {
    if (viewMode === HistoryViewMode.DETAIL) {
      const newDetailHeight = SHEET_PADDING_TOP + detailContentHeight + bottomPadding;
      sheetHeight.value = withTiming(newDetailHeight, TIMING_CONFIG);
    }
  }, [detailContentHeight, viewMode, bottomPadding, sheetHeight]);

  // Pan gesture for swipe-to-dismiss
  const panGesture = Gesture.Pan()
    .onUpdate((event) => {
      // Only allow dragging down (positive translationY)
      dragY.value = Math.max(0, event.translationY);
    })
    .onEnd((event) => {
      const shouldDismiss = 
        dragY.value > DISMISS_THRESHOLD || 
        event.velocityY > DISMISS_VELOCITY;
      
      if (shouldDismiss) {
        // Animate to dismissed position, then call onClose
        dragY.value = withTiming(sheetHeight.value, { duration: 200 }, () => {
          runOnJS(onClose)();
        });
      } else {
        // Animate back to original position
        dragY.value = withTiming(0, { duration: 200 });
      }
    });

  // Animated style for sheet position and height
  const animatedStyle = useAnimatedStyle(() => {
    const translateY = interpolate(
      progress.value,
      [0, 1],
      [0, sheetHeight.value]
    );
    return {
      height: sheetHeight.value,
      transform: [{ translateY: translateY + dragY.value }],
    };
  });
  
  // Animated styles for content transitions
  const listAnimatedStyle = useAnimatedStyle(() => {
    const opacity = interpolate(
      contentProgress.value,
      [0, 0.5, 1],
      [1, 0, 0]
    );
    const translateY = interpolate(
      contentProgress.value,
      [0, 1],
      [0, -20]
    );
    return {
      opacity,
      transform: [{ translateY }],
    };
  });
  
  const detailAnimatedStyle = useAnimatedStyle(() => {
    const opacity = interpolate(
      contentProgress.value,
      [0, 0.5, 1],
      [0, 0, 1]
    );
    const translateY = interpolate(
      contentProgress.value,
      [0, 1],
      [20, 0]
    );
    return {
      opacity,
      transform: [{ translateY }],
    };
  });

  const handleDelete = useCallback((recording, animateDelete) => {
    Alert.alert(
      'Delete Recording',
      'Delete this recording? This cannot be undone.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: () => {
            animateDelete(() => onDelete(recording.id));
          },
        },
      ]
    );
  }, [onDelete]);

  // Don't render when fully hidden (after exit animation completes)
  if (displayMode === HistoryViewMode.HIDDEN) {
    return null;
  }

  const isVisible = viewMode !== HistoryViewMode.HIDDEN;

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
        {/* List content */}
        {(displayMode === HistoryViewMode.LIST || displayMode === HistoryViewMode.DETAIL) && (
          <Animated.View 
            style={[
              styles.contentContainer,
              listAnimatedStyle,
              displayMode === HistoryViewMode.DETAIL && styles.absoluteContent,
            ]}
            pointerEvents={displayMode === HistoryViewMode.LIST ? 'auto' : 'none'}
          >
            <GestureDetector gesture={panGesture}>
              <View style={styles.header}>
                <View style={styles.dragHandle} />
                <View style={styles.headerContent}>
                  <Pressable
                    onPress={onClose}
                    style={({ pressed }) => [
                      styles.iconButton,
                      pressed && styles.iconButtonPressed,
                    ]}
                  >
                    <Ionicons name="close" size={24} color="#2E3A52" />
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
                  onPress={() => onSelectRecording(item)}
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
                  <Ionicons name="time-outline" size={36} color="#C7C7CC" />
                  <Text style={styles.emptyTitle}>No recordings yet</Text>
                  <Text style={styles.emptyText}>
                    Save a recording to see it here.
                  </Text>
                </View>
              }
              ListFooterComponent={<View style={{ height: insets.bottom + 16 }} />}
            />
          </Animated.View>
        )}

        {/* Detail content */}
        {displayMode === HistoryViewMode.DETAIL && selectedRecording && (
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
              <TouchableOpacity onPress={onBackToList} style={styles.iconButton}>
                <Ionicons name="chevron-back" size={24} color="#2E3A52" />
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
              >
                <Ionicons name="layers-outline" size={18} color="#4A90D9" />
              </TouchableOpacity>
            </View>

            <View style={styles.statsContent}>
              <StatsSummary
                distance={selectedRecording.stats?.distance}
                elapsedTime={selectedRecording.stats?.elapsedTime}
                elevationGain={selectedRecording.stats?.elevationGain}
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
    ...StyleSheet.absoluteFillObject,
    zIndex: 100,
  },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    paddingTop: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 10,
  },
  contentContainer: {
    flex: 1,
  },
  absoluteContent: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  header: {
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5EA',
  },
  dragHandle: {
    width: 36,
    height: 5,
    borderRadius: 2.5,
    backgroundColor: '#C7C7CC',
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
    backgroundColor: '#F1F2F6',
  },
  iconButtonPressed: {
    backgroundColor: '#E5E5EA',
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
    color: '#2E3A52',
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
    color: '#2E3A52',
  },
  emptyText: {
    marginTop: 6,
    fontSize: 14,
    color: '#8E8E93',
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
    color: '#2E3A52',
  },
  headerDate: {
    marginTop: 2,
    fontSize: 12,
    color: '#8E8E93',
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

HistoryBottomSheet.propTypes = {
  viewMode: PropTypes.oneOf([
    HistoryViewMode.HIDDEN,
    HistoryViewMode.LIST,
    HistoryViewMode.DETAIL,
  ]).isRequired,
  recordings: PropTypes.arrayOf(
    PropTypes.shape({
      id: PropTypes.string.isRequired,
      name: PropTypes.string.isRequired,
      date: PropTypes.number.isRequired,
      coordinates: PropTypes.array,
      stats: PropTypes.shape({
        distance: PropTypes.number,
        elevationGain: PropTypes.number,
        elapsedTime: PropTypes.number,
      }),
    })
  ),
  selectedRecording: PropTypes.shape({
    id: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    date: PropTypes.number.isRequired,
    coordinates: PropTypes.array,
    stats: PropTypes.shape({
      distance: PropTypes.number,
      elevationGain: PropTypes.number,
      elapsedTime: PropTypes.number,
    }),
  }),
  onClose: PropTypes.func.isRequired,
  onSelectRecording: PropTypes.func.isRequired,
  onBackToList: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  onAddAsOverlay: PropTypes.func.isRequired,
};

HistoryBottomSheet.defaultProps = {
  recordings: [],
  selectedRecording: null,
};

export default HistoryBottomSheet;
