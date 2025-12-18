import React from 'react';
import { StyleSheet, View, Text } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  formatDistance,
  formatElevation,
} from '../../../services/LocationTracker';

// Format time with smart hours display
function formatTime(seconds) {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Reusable component for displaying recording statistics
 * @param {Object} stats - Stats object with distance, elevationGain, and elapsedTime
 * @param {boolean} compact - If true, use compact styling for preview mode
 */
function RecordingStats({ stats, compact = false }) {
  const { distance = 0, elevationGain = 0, elapsedTime = 0 } = stats || {};

  return (
    <View style={compact ? styles.compactContainer : styles.container}>
      <View style={styles.statItem}>
        <Text style={compact ? styles.compactValue : styles.statValue}>
          {formatDistance(distance)}
        </Text>
        <Text style={styles.statLabel}>km</Text>
      </View>

      <View style={styles.statDivider} />

      <View style={styles.statItem}>
        <Text style={compact ? styles.compactValue : styles.statValue}>
          {formatTime(elapsedTime)}
        </Text>
        <Text style={styles.statLabel}>time</Text>
      </View>

      <View style={styles.statDivider} />

      <View style={styles.statItem}>
        <Text style={compact ? styles.compactValue : styles.statValue}>
          {formatElevation(elevationGain)}
        </Text>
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
  statDivider: {
    width: 1,
    height: 36,
    backgroundColor: '#E5E5EA',
  },
});

export default RecordingStats;
