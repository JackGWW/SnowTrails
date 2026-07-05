import React from 'react';
import { View, TouchableOpacity, Text, StyleSheet, Animated } from 'react-native';
import PropTypes from 'prop-types';
import Ionicons from "@react-native-vector-icons/ionicons/static";
import { RecordingState } from '../../utils/constants';

/**
 * Recording control buttons - record, pause, resume, save, delete.
 */
function RecordingControls({
  recordingState,
  onStart,
  onPause,
  onResume,
  onDelete,
  onSave,
  translateY,
  isViewingHistory,
}) {
  // Hide controls when viewing historical recordings
  if (isViewingHistory) {
    return null;
  }

  return (
    <Animated.View style={[styles.container, { bottom: 24, transform: [{ translateY }] }]}>
      {recordingState === RecordingState.IDLE && (
        <TouchableOpacity
          style={styles.recordButton}
          onPress={onStart}
          activeOpacity={0.8}
        >
          <Ionicons name="radio-button-on" size={20} color="#FF3B30" />
          <Text style={styles.recordButtonText}>Record</Text>
        </TouchableOpacity>
      )}

      {recordingState === RecordingState.RECORDING && (
        <TouchableOpacity
          style={styles.pauseButton}
          onPress={onPause}
          activeOpacity={0.8}
        >
          <Ionicons name="pause" size={28} color="#FFFFFF" />
        </TouchableOpacity>
      )}

      {recordingState === RecordingState.PAUSED && (
        <View style={styles.pausedContainer}>
          <TouchableOpacity
            style={styles.deleteButton}
            onPress={onDelete}
            activeOpacity={0.8}
          >
            <Ionicons name="trash-outline" size={20} color="#FF3B30" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.resumeButton}
            onPress={onResume}
            activeOpacity={0.8}
          >
            <Ionicons name="play" size={28} color="#FFFFFF" />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.saveButton}
            onPress={onSave}
            activeOpacity={0.8}
          >
            <Ionicons name="save-outline" size={20} color="#007AFF" />
          </TouchableOpacity>
        </View>
      )}
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    alignSelf: 'center',
    alignItems: 'center',
    overflow: 'visible',
  },
  recordButton: {
    height: 44,
    paddingHorizontal: 20,
    borderRadius: 22,
    backgroundColor: '#FFFFFF',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: '#2E3A52',
    marginLeft: 8,
  },
  pauseButton: {
    height: 56,
    width: 56,
    borderRadius: 28,
    backgroundColor: '#FF9500',
    alignItems: 'center',
    justifyContent: 'center',
  },
  pausedContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    width: 200,
  },
  deleteButton: {
    height: 40,
    width: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#FF3B30',
  },
  resumeButton: {
    height: 56,
    width: 56,
    borderRadius: 28,
    backgroundColor: '#34C759',
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButton: {
    height: 40,
    width: 40,
    borderRadius: 20,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: '#007AFF',
  },
});

RecordingControls.propTypes = {
  recordingState: PropTypes.oneOf([
    RecordingState.IDLE,
    RecordingState.RECORDING,
    RecordingState.PAUSED,
  ]).isRequired,
  onStart: PropTypes.func.isRequired,
  onPause: PropTypes.func.isRequired,
  onResume: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
  translateY: PropTypes.object.isRequired,
  isViewingHistory: PropTypes.bool,
};

export default RecordingControls;

