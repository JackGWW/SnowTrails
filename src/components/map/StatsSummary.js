import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { formatDistance, formatElevation } from '../../services/LocationTracker';
import { formatTime } from '../../utils/formatters';

/**
 * Pure presentational component displaying recording statistics.
 * Shows distance, elapsed time, and elevation gain in a horizontal row.
 * Used by RecordingStatsBar (live recording) and directly in modals/sheets.
 */
function StatsSummary({ distance, elapsedTime, elevationGain, compact }) {
  const valueStyle = compact ? styles.compactValue : styles.statValue;

  return (
    <View style={styles.container}>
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

StatsSummary.propTypes = {
  distance: PropTypes.number,
  elapsedTime: PropTypes.number,
  elevationGain: PropTypes.number,
  compact: PropTypes.bool,
};

StatsSummary.defaultProps = {
  distance: 0,
  elapsedTime: 0,
  elevationGain: 0,
  compact: false,
};

export default StatsSummary;

