import { View, TouchableOpacity, Text, StyleSheet, Animated } from 'react-native';
import Ionicons from '@react-native-vector-icons/ionicons/static';
import { colors } from '../../theme';
import type { RecordingSession } from '../../types';

interface Props {
  /** Null when nothing is being recorded. */
  status: RecordingSession['status'] | null;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onDelete: () => void;
  onSave: () => void;
  translateY: Animated.AnimatedInterpolation<number>;
}

/**
 * Recording control buttons - record, pause, resume, save, delete.
 */
function RecordingControls({
  status,
  onStart,
  onPause,
  onResume,
  onDelete,
  onSave,
  translateY,
}: Props) {
  return (
    <Animated.View style={[styles.container, { bottom: 24, transform: [{ translateY }] }]}>
      {status === null && (
        <TouchableOpacity
          style={styles.recordButton}
          onPress={onStart}
          accessibilityRole="button"
          accessibilityLabel="Record"
          activeOpacity={0.8}
        >
          <Ionicons name="radio-button-on" size={20} color={colors.red} />
          <Text style={styles.recordButtonText}>Record</Text>
        </TouchableOpacity>
      )}

      {status === 'recording' && (
        <TouchableOpacity
          style={styles.pauseButton}
          onPress={onPause}
          accessibilityRole="button"
          accessibilityLabel="Pause recording"
          activeOpacity={0.8}
        >
          <Ionicons name="pause" size={28} color={colors.white} />
        </TouchableOpacity>
      )}

      {status === 'paused' && (
        <View style={styles.pausedContainer}>
          <TouchableOpacity
            style={styles.deleteButton}
            onPress={onDelete}
            accessibilityRole="button"
            accessibilityLabel="Delete recording"
            activeOpacity={0.8}
          >
            <Ionicons name="trash-outline" size={20} color={colors.red} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.resumeButton}
            onPress={onResume}
            accessibilityRole="button"
            accessibilityLabel="Resume recording"
            activeOpacity={0.8}
          >
            <Ionicons name="play" size={28} color={colors.white} />
          </TouchableOpacity>
          <TouchableOpacity
            style={styles.saveButton}
            onPress={onSave}
            accessibilityRole="button"
            accessibilityLabel="Save recording"
            activeOpacity={0.8}
          >
            <Ionicons name="save-outline" size={20} color={colors.blue} />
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
    backgroundColor: colors.white,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  recordButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: colors.ink,
    marginLeft: 8,
  },
  pauseButton: {
    height: 56,
    width: 56,
    borderRadius: 28,
    backgroundColor: colors.orange,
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
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.red,
  },
  resumeButton: {
    height: 56,
    width: 56,
    borderRadius: 28,
    backgroundColor: colors.green,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveButton: {
    height: 40,
    width: 40,
    borderRadius: 20,
    backgroundColor: colors.white,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1.5,
    borderColor: colors.blue,
  },
});

export default RecordingControls;

