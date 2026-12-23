import { useRef, useState } from 'react';
import { StyleSheet, View, Text, Pressable, Animated, Dimensions, useAnimatedValue } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { useRoutePreview } from '../../hooks';
import { colors, fonts } from '../../theme';
import type { RecordingSummary } from '../../types';
import {
  formatDistance,
  formatElevation,
  formatRecordingDate,
  formatTime,
} from '../../utils/formatters';
import { RouteThumbnail } from '../ui';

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
  const [isDeleting, setIsDeleting] = useState(false);
  const slideAnim = useAnimatedValue(0);
  const opacityAnim = useAnimatedValue(1);
  const heightAnim = useAnimatedValue(1);
  const { stats } = recording;
  const route = useRoutePreview(recording.id);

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
    <Pressable
      style={({ pressed }) => [styles.deleteAction, pressed && styles.deleteActionPressed]}
      onPress={handleDelete}
      accessibilityRole="button"
      accessibilityLabel="Delete recording"
    >
      <Ionicons name="trash-outline" size={22} color={colors.white} />
      <Text style={styles.deleteText}>Delete</Text>
    </Pressable>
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
        // Only while it goes away, because with large text a row can be taller than this.
        style={
          isDeleting && {
            maxHeight: heightAnim.interpolate({ inputRange: [0, 1], outputRange: [0, 200] }),
          }
        }
      >
      <Swipeable
        ref={swipeableRef}
        renderRightActions={renderRightActions}
        overshootRight={false}
        enabled={!isDeleting}
      >
        <Pressable
          onPress={onPress}
          ph-label="Recording in history"
          accessibilityRole="button"
          disabled={isDeleting}
          style={({ pressed }) => [styles.row, pressed && styles.rowPressed]}
        >
          <RouteThumbnail route={route} size={68} />
          <View style={styles.text}>
            <Text style={styles.name} numberOfLines={1}>
              {recording.name}
            </Text>
            <Text style={styles.date} numberOfLines={1}>
              {formatRecordingDate(recording.date)}
            </Text>
            <View style={styles.stats}>
              <Text style={styles.stat}>{formatDistance(stats.distance)} km</Text>
              <Text style={styles.stat}>{formatTime(stats.elapsedTime)}</Text>
              <Text style={styles.stat}>{formatElevation(stats.elevationGain)} m climb</Text>
            </View>
          </View>
          <Ionicons name="chevron-forward" size={18} color={colors.faint} />
        </Pressable>
      </Swipeable>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  animatedContainer: {
    overflow: 'hidden',
  },
  row: {
    paddingVertical: 12,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: colors.white,
  },
  rowPressed: {
    backgroundColor: colors.frost,
  },
  text: {
    flex: 1,
  },
  name: {
    fontFamily: fonts.bold,
    fontSize: 18,
    color: colors.ink,
  },
  date: {
    marginTop: 1,
    fontSize: 14,
    color: colors.slate,
  },
  stats: {
    marginTop: 5,
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 14,
  },
  stat: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.ink,
  },
  deleteAction: {
    width: 88,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    backgroundColor: colors.red,
  },
  deleteActionPressed: {
    opacity: 0.8,
  },
  deleteText: {
    fontFamily: fonts.bold,
    fontSize: 14,
    color: colors.white,
  },
});

export default RecordingListItem;
