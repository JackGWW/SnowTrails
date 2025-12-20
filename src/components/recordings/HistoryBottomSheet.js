import React, { useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Animated,
  Dimensions,
  Pressable,
  Alert,
} from 'react-native';
import PropTypes from 'prop-types';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import RecordingListItem from './components/RecordingListItem';
import RecordingStats from './components/RecordingStats';

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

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

  // Sheet heights
  const LIST_HEIGHT = SCREEN_HEIGHT * 0.5;
  const DETAIL_HEIGHT = 150 + insets.bottom;

  // Start hidden (translated down off screen)
  const translateY = useRef(new Animated.Value(LIST_HEIGHT)).current;

  // Get current height based on view mode (not animated - just switches)
  const currentHeight = viewMode === 'detail' ? DETAIL_HEIGHT : LIST_HEIGHT;

  // Animate sheet position when viewMode changes
  useEffect(() => {
    if (viewMode === 'hidden') {
      // Slide down off screen
      Animated.spring(translateY, {
        toValue: LIST_HEIGHT,
        useNativeDriver: true,
        tension: 65,
        friction: 11,
      }).start();
    } else if (viewMode === 'list') {
      // Slide up to visible position
      Animated.spring(translateY, {
        toValue: 0,
        useNativeDriver: true,
        tension: 65,
        friction: 11,
      }).start();
    } else if (viewMode === 'detail') {
      // Stay visible, height changes via style (not animated)
      Animated.spring(translateY, {
        toValue: 0,
        useNativeDriver: true,
        tension: 65,
        friction: 11,
      }).start();
    }
  }, [viewMode, translateY, LIST_HEIGHT]);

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

  const isVisible = viewMode !== 'hidden';

  return (
    <GestureHandlerRootView
      style={styles.gestureRoot}
      pointerEvents={isVisible ? 'auto' : 'none'}
    >
      <Animated.View
        style={[
          styles.sheet,
          {
            height: currentHeight,
            transform: [{ translateY }],
          },
        ]}
      >
        {/* Handle indicator */}
        <View style={styles.handleContainer}>
          <View style={styles.handle} />
        </View>

        {/* List content */}
        {viewMode === 'list' && (
          <View style={styles.contentContainer}>
            <View style={styles.header}>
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
          </View>
        )}

        {/* Detail content */}
        {viewMode === 'detail' && selectedRecording && (
          <View style={[styles.detailContainer, { paddingBottom: insets.bottom }]}>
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

            <RecordingStats stats={selectedRecording.stats} compact />
          </View>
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
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 10,
  },
  handleContainer: {
    alignItems: 'center',
    paddingTop: 8,
    paddingBottom: 4,
  },
  handle: {
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: '#D1D1D6',
  },
  contentContainer: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E5E5EA',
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
    flex: 1,
  },
  detailHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 8,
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
  viewMode: PropTypes.oneOf(['hidden', 'list', 'detail']).isRequired,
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
