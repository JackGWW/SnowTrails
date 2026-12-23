import { useRef, useState } from 'react';
import { StyleSheet, View, Text, Pressable, Animated, Dimensions, useAnimatedValue } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { colors } from '../../theme';
import type { RecordingSummary } from '../../types';
import {
  formatDistance,
  formatElevation,
  formatRecordingDate,
  formatTime,
} from '../../utils/formatters';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const SLIDE_DURATION = 250;

interface Props {
  recording: RecordingSummary;
  onPress: () => void;
  /** Call `animateOut` once the user confirms. Its callback runs when the item has gone. */
  onDelete: (recording: RecordingSummary, animateOut: (onGone: () => void) => void) => void;
}

function RecordingListItem({ recording, onPress, onDelete }: Props) {
  const swipeableRef = useRef<SwipeableMethods>(null);
  const [isPressed, setIsPressed] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const slideAnim = useAnimatedValue(0);
  const opacityAnim = useAnimatedValue(1);
  const heightAnim = useAnimatedValue(1);
  const { stats } = recording;

  const animateOut = (onGone: () => void) => {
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
    ]).start(onGone);
  };

  const handleDelete = () => {
    swipeableRef.current?.close();
    onDelete(recording, animateOut);
  };

  const renderRightActions = () => (
    <View style={styles.deleteActionWrapper}>
      <Pressable
        style={styles.deleteAction}
        onPress={handleDelete}
        accessibilityRole="button"
        accessibilityLabel="Delete recording"
        android_ripple={{ color: '#CC2F26' }}
      >
        {({ pressed }) => (
          <View style={[styles.deleteActionContent, pressed && styles.deleteActionPressed]}>
            <Ionicons name="trash-outline" size={22} color={colors.white} />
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
              ph-label="Recording in history"
              accessibilityRole="button"
              onPressIn={() => setIsPressed(true)}
              onPressOut={() => setIsPressed(false)}
              android_ripple={{
                color: colors.border,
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
                <Text style={styles.subtitle}>{formatRecordingDate(recording.date)}</Text>
                <View style={styles.statsRow}>
                  <Text style={styles.statText}>
                    {formatDistance(stats.distance)} km
                  </Text>
                  <Text style={styles.statDivider}>•</Text>
                  <Text style={styles.statText}>
                    {formatTime(stats.elapsedTime)}
                  </Text>
                  <Text style={styles.statDivider}>•</Text>
                  <Text style={styles.statText}>
                    {formatElevation(stats.elevationGain)} m
                  </Text>
                </View>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.faint} />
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
    backgroundColor: colors.white,
    borderRadius: 16,
    // Shadow styles
    shadowColor: colors.black,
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
    backgroundColor: colors.fill,
  },
  textContainer: {
    flex: 1,
    marginRight: 12,
  },
  title: {
    fontSize: 16,
    fontWeight: '700',
    color: colors.ink,
  },
  subtitle: {
    marginTop: 4,
    fontSize: 13,
    color: colors.muted,
  },
  statsRow: {
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
  },
  statText: {
    fontSize: 13,
    color: colors.ink,
    fontWeight: '600',
  },
  statDivider: {
    marginHorizontal: 6,
    fontSize: 12,
    color: colors.faint,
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
    backgroundColor: colors.red,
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

export default RecordingListItem;
