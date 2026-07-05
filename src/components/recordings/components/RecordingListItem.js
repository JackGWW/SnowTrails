import React, { useMemo, useRef, useState, useCallback } from 'react';
import { StyleSheet, View, Text, Pressable, Animated, Dimensions } from 'react-native';
import PropTypes from 'prop-types';
import { Swipeable } from 'react-native-gesture-handler';
import Ionicons from "@react-native-vector-icons/ionicons/static";
import {
  formatDistance,
  formatElevation,
} from '../../../services/LocationTracker';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SLIDE_DURATION = 250;

const formatTime = (seconds) => {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs
      .toString()
      .padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
};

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

function RecordingListItem({ recording, onPress, onDelete }) {
  const swipeableRef = useRef(null);
  const [isPressed, setIsPressed] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const slideAnim = useRef(new Animated.Value(0)).current;
  const opacityAnim = useRef(new Animated.Value(1)).current;
  const heightAnim = useRef(new Animated.Value(1)).current;
  const stats = recording.stats || {};

  const formattedDate = useMemo(
    () => formatRecordingDate(recording.date),
    [recording.date]
  );

  const animateDelete = useCallback((callback) => {
    setIsDeleting(true);
    
    // Close the swipeable first
    swipeableRef.current?.close();
    
    // Run slide + fade together (native driver), then collapse height
    Animated.sequence([
      // Slide left and fade out together
      Animated.parallel([
        Animated.timing(slideAnim, {
          toValue: -SCREEN_WIDTH,
          duration: SLIDE_DURATION,
          useNativeDriver: true,
        }),
        Animated.timing(opacityAnim, {
          toValue: 0,
          duration: SLIDE_DURATION,
          useNativeDriver: true,
        }),
      ]),
      // Collapse height (can't use native driver for layout properties)
      Animated.timing(heightAnim, {
        toValue: 0,
        duration: 150,
        useNativeDriver: false,
      }),
    ]).start(() => {
      callback();
    });
  }, [slideAnim, opacityAnim, heightAnim]);

  const handleDelete = () => {
    swipeableRef.current?.close();
    onDelete(recording, animateDelete);
  };

  const renderRightActions = () => (
    <View style={styles.deleteActionWrapper}>
      <Pressable
        style={styles.deleteAction}
        onPress={handleDelete}
        android_ripple={{ color: '#CC2F26' }}
      >
        {({ pressed }) => (
          <View style={[styles.deleteActionContent, pressed && styles.deleteActionPressed]}>
            <Ionicons name="trash-outline" size={22} color="#FFFFFF" />
          </View>
        )}
      </Pressable>
    </View>
  );

  return (
    <Animated.View
      style={[
        styles.animatedContainer,
        {
          transform: [{ translateX: slideAnim }],
          opacity: opacityAnim,
        },
      ]}
    >
      <Animated.View
        style={{
          maxHeight: heightAnim.interpolate({
            inputRange: [0, 1],
            outputRange: [0, 200], // Max expected height for a list item
          }),
        }}
      >
      <Swipeable
        ref={swipeableRef}
        renderRightActions={renderRightActions}
        overshootRight={false}
        enabled={!isDeleting}
      >
        {/* Padding wrapper gives shadow room to render within Swipeable's clipped area */}
        <View style={styles.shadowPadding}>
          <View style={styles.card}>
            <Pressable
              onPress={onPress}
              onPressIn={() => setIsPressed(true)}
              onPressOut={() => setIsPressed(false)}
              android_ripple={{
                color: '#E5E5EA',
                borderless: false,
              }}
              style={({ pressed }) => [
                styles.cardContent,
                (pressed || isPressed) && styles.cardContentPressed,
              ]}
              disabled={isDeleting}
            >
              <View style={styles.textContainer}>
                <Text style={styles.title} numberOfLines={1}>
                  {recording.name}
                </Text>
                <Text style={styles.subtitle}>{formattedDate}</Text>
                <View style={styles.statsRow}>
                  <Text style={styles.statText}>
                    {formatDistance(stats.distance || 0)} km
                  </Text>
                  <Text style={styles.statDivider}>•</Text>
                  <Text style={styles.statText}>
                    {formatTime(stats.elapsedTime || 0)}
                  </Text>
                  <Text style={styles.statDivider}>•</Text>
                  <Text style={styles.statText}>
                    {formatElevation(stats.elevationGain || 0)} m
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color="#C7C7CC" />
            </Pressable>
          </View>
        </View>
      </Swipeable>
      </Animated.View>
    </Animated.View>
  );
}

const SHADOW_SPACE = 8; // Space for shadow to render without clipping

const styles = StyleSheet.create({
  animatedContainer: {
    overflow: 'hidden',
  },
  shadowPadding: {
    // Padding gives shadow room to render within Swipeable's clipped area
    paddingHorizontal: SHADOW_SPACE,
    paddingVertical: SHADOW_SPACE,
  },
  card: {
    backgroundColor: '#FFFFFF',
    borderRadius: 16,
    // Shadow styles
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.08,
    shadowRadius: 8,
    elevation: 3,
  },
  cardContent: {
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    overflow: 'hidden', // For Android ripple clipping
  },
  cardContentPressed: {
    backgroundColor: '#F1F2F6',
  },
  textContainer: {
    flex: 1,
    marginRight: 12,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: '#2E3A52',
  },
  subtitle: {
    marginTop: 4,
    fontSize: 13,
    color: '#8E8E93',
  },
  statsRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  statText: {
    fontSize: 13,
    color: '#2E3A52',
    fontWeight: '600',
  },
  statDivider: {
    marginHorizontal: 6,
    fontSize: 12,
    color: '#C7C7CC',
  },
  deleteActionWrapper: {
    // Matches the vertical padding of shadowPadding so delete button aligns with card
    paddingVertical: SHADOW_SPACE,
    paddingLeft: 4,
    paddingRight: SHADOW_SPACE,
  },
  deleteAction: {
    width: 68,
    flex: 1,
    backgroundColor: '#FF3B30',
    borderRadius: 16,
    overflow: 'hidden',
  },
  deleteActionContent: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteActionPressed: {
    backgroundColor: 'rgba(0, 0, 0, 0.1)',
  },
});

RecordingListItem.propTypes = {
  recording: PropTypes.shape({
    id: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    date: PropTypes.number.isRequired,
    stats: PropTypes.shape({
      distance: PropTypes.number,
      elevationGain: PropTypes.number,
      elapsedTime: PropTypes.number,
    }),
  }).isRequired,
  onPress: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
};

export default RecordingListItem;
