import { View, Text, StyleSheet } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { colors } from '../../theme';
import type { RecordingStats } from '../../types';
import { formatDistance, formatElevation, formatTime } from '../../utils/formatters';

interface Props extends RecordingStats {
  compact?: boolean;
}

/** Distance, time and elevation gain in a row. */
function StatsSummary({ distance, elapsedTime, elevationGain, compact = false }: Props) {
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
          m<Ionicons name="arrow-up" size={12} color={colors.muted} />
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
    color: colors.ink,
    letterSpacing: -0.5,
  },
  compactValue: {
    fontSize: 22,
    fontWeight: '700',
    color: colors.ink,
    letterSpacing: -0.5,
  },
  statLabel: {
    fontSize: 13,
    color: colors.muted,
    marginTop: 2,
    fontWeight: '500',
  },
  divider: {
    width: 1,
    height: 36,
    backgroundColor: colors.border,
  },
});

export default StatsSummary;

