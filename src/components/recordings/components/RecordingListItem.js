import React, { useMemo, useRef } from 'react';
import { StyleSheet, View, Text, TouchableOpacity } from 'react-native';
import PropTypes from 'prop-types';
import { Swipeable } from 'react-native-gesture-handler';
import { Ionicons } from '@expo/vector-icons';
import {
  formatDistance,
  formatElevation,
} from '../../../services/LocationTracker';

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
  const stats = recording.stats || {};

  const formattedDate = useMemo(
    () => formatRecordingDate(recording.date),
    [recording.date]
  );

  const handleDelete = () => {
    swipeableRef.current?.close();
    onDelete(recording);
  };

  const renderRightActions = () => (
    <TouchableOpacity style={styles.deleteAction} onPress={handleDelete}>
      <Ionicons name="trash-outline" size={22} color="#FFFFFF" />
    </TouchableOpacity>
  );

  return (
    <View style={styles.shadowContainer}>
      <Swipeable
        ref={swipeableRef}
        renderRightActions={renderRightActions}
        overshootRight={false}
      >
        <TouchableOpacity
          style={styles.container}
          onPress={onPress}
          activeOpacity={0.7}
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
        </TouchableOpacity>
      </Swipeable>
    </View>
  );
}

const styles = StyleSheet.create({
  shadowContainer: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
    elevation: 3,
    borderRadius: 16,
    backgroundColor: 'transparent',
  },
  container: {
    backgroundColor: '#FFFFFF',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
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
  deleteAction: {
    width: 72,
    marginLeft: 12,
    backgroundColor: '#FF3B30',
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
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
