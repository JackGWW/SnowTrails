import React from 'react';
import { StyleSheet, Animated, Platform } from 'react-native';
import PropTypes from 'prop-types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import StatsSummary from './StatsSummary';

/**
 * Animated stats bar displayed at the bottom of the screen during active recording.
 * Wraps StatsSummary with positioning, shadows, and slide animation support.
 */
function RecordingStatsBar({ distance, elapsedTime, elevationGain, translateY, onLayout }) {
  const insets = useSafeAreaInsets();

  const paddingBottom =
    Platform.OS === 'ios'
      ? Math.max(0, insets.bottom - 20)
      : Math.min(10, insets.bottom - 5);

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
    backgroundColor: '#FFFFFF',
    paddingTop: 10,
    paddingHorizontal: 16,
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 8,
  },
});

RecordingStatsBar.propTypes = {
  distance: PropTypes.number.isRequired,
  elapsedTime: PropTypes.number.isRequired,
  elevationGain: PropTypes.number.isRequired,
  translateY: PropTypes.object.isRequired,
  onLayout: PropTypes.func,
};

RecordingStatsBar.defaultProps = {
  onLayout: undefined,
};

export default RecordingStatsBar;

