import { Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, fonts, SCREEN_MARGIN } from '../../theme';
import type { RecordingSession, RecordingStats } from '../../types';
import { BottomPanel, Button, StatsRow } from '../ui';
import { toStats } from './recordingStats';

interface Props {
  /** Null when nothing is being recorded. */
  status: RecordingSession['status'] | null;
  stats: RecordingStats;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  onFinish: () => void;
  onDelete: () => void;
  onOpenHistory: () => void;
  onHeightChange: (height: number) => void;
}

/** The buttons along the bottom of the map, joined by live figures while recording. */
export default function RecordingControls({
  status,
  stats,
  onStart,
  onPause,
  onResume,
  onFinish,
  onDelete,
  onOpenHistory,
  onHeightChange,
}: Props) {
  if (status === null) {
    return (
      <View
        style={styles.idle}
        pointerEvents="box-none"
        onLayout={({ nativeEvent }) => onHeightChange(nativeEvent.layout.height)}
      >
        <Button
          label="Record route"
          icon="radio-button-on"
          onPress={onStart}
          style={styles.recordButton}
        />
        <Button label="History" icon="time-outline" variant="floating" onPress={onOpenHistory} />
      </View>
    );
  }

  const isPaused = status === 'paused';

  return (
    <BottomPanel onHeightChange={onHeightChange}>
      <View style={styles.status}>
        <View style={[styles.dot, isPaused && styles.pausedDot]} />
        <Text style={[styles.statusText, isPaused && styles.pausedText]}>
          {isPaused ? 'Paused' : 'Recording'}
        </Text>
      </View>
      <StatsRow stats={toStats(stats)} size="large" />

      {isPaused ? (
        <>
          <View style={styles.buttons}>
            <Button
              label="Resume"
              icon="play"
              variant="secondary"
              onPress={onResume}
              style={styles.button}
            />
            <Button label="Finish" icon="checkmark" onPress={onFinish} style={styles.button} />
          </View>
          <Pressable
            onPress={onDelete}
            accessibilityRole="button"
            accessibilityLabel="Delete recording"
            style={({ pressed }) => [styles.delete, pressed && styles.deletePressed]}
          >
            <Text style={styles.deleteText}>Delete recording</Text>
          </Pressable>
        </>
      ) : (
        <View style={styles.buttons}>
          <Button
            label="Pause"
            icon="pause"
            variant="secondary"
            onPress={onPause}
            style={styles.button}
          />
        </View>
      )}
    </BottomPanel>
  );
}

const styles = StyleSheet.create({
  idle: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: SCREEN_MARGIN,
    paddingBottom: SCREEN_MARGIN,
    flexDirection: 'row',
    gap: 10,
  },
  recordButton: {
    flex: 1,
  },
  status: {
    marginBottom: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  dot: {
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: colors.red,
  },
  pausedDot: {
    backgroundColor: colors.slate,
  },
  statusText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.red,
  },
  pausedText: {
    color: colors.slate,
  },
  buttons: {
    marginTop: 14,
    flexDirection: 'row',
    gap: 10,
  },
  button: {
    flex: 1,
  },
  delete: {
    minHeight: 44,
    marginTop: 6,
    marginBottom: -8,
    paddingHorizontal: 16,
    alignSelf: 'center',
    justifyContent: 'center',
  },
  deletePressed: {
    opacity: 0.6,
  },
  deleteText: {
    fontFamily: fonts.bold,
    fontSize: 15,
    color: colors.red,
  },
});
