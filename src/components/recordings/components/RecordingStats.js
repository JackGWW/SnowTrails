import React from 'react';
import { StyleSheet, View, Text, Platform } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  formatDistance,
  formatElevation,
} from '../../../services/LocationTracker';
import { formatTime } from '../../../utils/formatters';

/**
 * Reusable component for displaying recording statistics.
 * Matches the styling of StatsBar.js for consistency.
 * @param {Object} stats - Stats object with distance, elevationGain, and elapsedTime
 * @param {boolean} compact - If true, use compact styling for preview mode
 */
function RecordingStats({ stats, compact = false }) {
  const insets = useSafeAreaInsets();
  const { distance = 0, elevationGain = 0, elapsedTime = 0 } = stats || {};

  // Match StatsBar.js padding logic for iOS vs Android
  const paddingBottom =
    Platform.OS === 'ios'
      ? Math.max(0, insets.bottom - 20)
      : Math.min(25, insets.bottom + 20); //24 vs 15

  const containerStyle = compact ? styles.compactContainer : styles.container;
  const valueStyle = compact ? styles.compactValue : styles.statValue;

  return (
    <View style={[containerStyle, { paddingBottom }]}>
      <View style={styles.statItem}>
        <Text style={valueStyle}>{formatDistance(distance)}</Text>
        <Text style={styles.statLabel}>km</Text>
      </View>

      <View style={styles.divider} />

      <View style={styles.statItem}>
        <Text style={valueStyle}>{formatTime(elapsedTime)}</Text>
        <Text style={styles.statLabel}>time</Text>
      </View>

      <View style={styles.divider} />

      <View style={styles.statItem}>
        <Text style={valueStyle}>{formatElevation(elevationGain)}</Text>
        <Text style={styles.statLabel}>
          m<Ionicons name="arrow-up" size={12} color="#8E8E93" />
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 16,
  },
  compactContainer: {
    flexDirection: 'row',
    justifyContent: 'space-around',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 12,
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
  compactValue: {
    fontSize: 22,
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

export default RecordingStats;
