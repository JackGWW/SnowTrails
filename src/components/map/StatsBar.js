import React from 'react';
import { View, Text, StyleSheet, Animated, Platform } from 'react-native';
import PropTypes from 'prop-types';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { formatDistance, formatElevation } from '../../services/LocationTracker';
import { formatTime } from '../../utils/formatters';

/**
 * Stats bar component displayed at bottom during recording.
 * Shows distance, elapsed time, and elevation gain.
 */
function StatsBar({ distance, elapsedTime, elevationGain, translateY, onLayout }) {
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
      <View style={styles.statItem}>
        <Text style={styles.statValue}>{formatDistance(distance)}</Text>
        <Text style={styles.statLabel}>km</Text>
      </View>
      <View style={styles.divider} />
      <View style={styles.statItem}>
        <Text style={styles.statValue}>{formatTime(elapsedTime)}</Text>
        <Text style={styles.statLabel}>time</Text>
      </View>
      <View style={styles.divider} />
      <View style={styles.statItem}>
        <Text style={styles.statValue}>{formatElevation(elevationGain)}</Text>
        <Text style={styles.statLabel}>
          m<Ionicons name="arrow-up" size={12} color="#8E8E93" />
        </Text>
      </View>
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
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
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
  statItem: {
    alignItems: 'center',
    flex: 1,
  },
  statValue: {
    fontSize: 28,
    fontWeight: '700',
    color: '#2E3A52',
    letterSpacing: -0.5,
  },
  statLabel: {
    fontSize: 13,
    color: '#8E8E93',
    marginTop: 2,
    fontWeight: '500',
  },
  divider: {
    width: 1,
    height: 36,
    backgroundColor: '#E5E5EA',
  },
});

StatsBar.propTypes = {
  distance: PropTypes.number.isRequired,
  elapsedTime: PropTypes.number.isRequired,
  elevationGain: PropTypes.number.isRequired,
  translateY: PropTypes.object.isRequired,
  onLayout: PropTypes.func,
};

StatsBar.defaultProps = {
  onLayout: undefined,
};

export default StatsBar;

