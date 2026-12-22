import { Animated, Platform, StyleSheet, type LayoutChangeEvent } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../../theme';
import type { RecordingStats } from '../../types';
import StatsSummary from './StatsSummary';

interface Props extends RecordingStats {
  /** While hidden, the bar waits below the edge of the screen. */
  isHidden: boolean;
  translateY: Animated.AnimatedInterpolation<number>;
  onLayout: (event: LayoutChangeEvent) => void;
}

/**
 * Animated stats bar displayed at the bottom of the screen during active recording.
 * Wraps StatsSummary with positioning, shadows, and slide animation support.
 */
function RecordingStatsBar({
  isHidden,
  distance,
  elapsedTime,
  elevationGain,
  translateY,
  onLayout,
}: Props) {
  const insets = useSafeAreaInsets();

  const paddingBottom =
    Platform.OS === 'ios'
      ? Math.max(0, insets.bottom - 20)
      : Math.min(10, Math.max(0, insets.bottom - 5));

  return (
    <Animated.View
      style={[
        styles.container,
        {
          paddingBottom,
          transform: [{ translateY }],
        },
      ]}
      onLayout={onLayout}
      accessibilityElementsHidden={isHidden}
      importantForAccessibility={isHidden ? 'no-hide-descendants' : 'auto'}
    >
      <StatsSummary
        distance={distance}
        elapsedTime={elapsedTime}
        elevationGain={elevationGain}
      />
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    backgroundColor: colors.white,
    paddingTop: 10,
    paddingHorizontal: 16,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: colors.black,
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 8,
  },
});

export default RecordingStatsBar;

