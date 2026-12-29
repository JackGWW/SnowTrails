import { StyleSheet, Text, View } from 'react-native';
import { colors, fonts, SCREEN_MARGIN } from '../../theme';
import { formatClockTime } from '../../utils/formatters';
import type { RecordingSession, RecordingStats } from '../../types';
import { BottomPanel, Button, StatsRow } from '../ui';
import DeleteLink from './DeleteLink';
import { toStats } from './recordingStats';

interface Props {
  /** Null when nothing is being recorded. */
  status: RecordingSession['status'] | null;
  /** Up to the end of the hike, if it has ended. */
  stats: RecordingStats;
  /** When the hike ended, if the recording was left on after it. While recording, that is a guess. */
  hikeEndedAt: number | null;
  onStart: () => void;
  onPause: () => void;
  onResume: () => void;
  /** The answers to whether the hike is over. */
  onStillHiking: () => void;
  onEndHike: () => void;
  onFinish: () => void;
  onDelete: () => void;
  onOpenHistory: () => void;
  onHeightChange: (height: number) => void;
}

/** The buttons along the bottom of the map, joined by live figures while recording. */
export default function RecordingControls({
  status,
  stats,
  hikeEndedAt,
  onStart,
  onPause,
  onResume,
  onStillHiking,
  onEndHike,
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

  if (status === 'recording' && hikeEndedAt !== null) {
    return (
      <BottomPanel onHeightChange={onHeightChange}>
        <Status label="Still recording" isActive />
        <Text style={styles.question} accessibilityRole="header" accessibilityLiveRegion="polite">
          Did you finish at {formatClockTime(hikeEndedAt)}?
        </Text>
        <View style={styles.buttons}>
          <Button
            label="Still hiking"
            variant="secondary"
            onPress={onStillHiking}
            style={styles.button}
          />
          <Button label="Yes, finish" onPress={onEndHike} style={styles.button} />
        </View>
      </BottomPanel>
    );
  }

  if (status === 'recording') {
    return (
      <BottomPanel onHeightChange={onHeightChange}>
        <Status label="Recording" isActive />
        <StatsRow stats={toStats(stats)} size="large" />
        <View style={styles.buttons}>
          <Button
            label="Pause"
            icon="pause"
            variant="secondary"
            onPress={onPause}
            style={styles.button}
          />
        </View>
      </BottomPanel>
    );
  }

  return (
    <BottomPanel onHeightChange={onHeightChange}>
      <Status
        label={hikeEndedAt === null ? 'Paused' : `Finished at ${formatClockTime(hikeEndedAt)}`}
        isActive={false}
      />
      <StatsRow stats={toStats(stats)} size="large" />
      <View style={styles.buttons}>
        <Button
          label="Resume"
          icon="play"
          variant="secondary"
          onPress={onResume}
          style={styles.button}
        />
        <Button
          label={hikeEndedAt === null ? 'Finish' : 'Save'}
          icon="checkmark"
          onPress={onFinish}
          style={styles.button}
        />
      </View>
      <DeleteLink onPress={onDelete} />
    </BottomPanel>
  );
}

function Status({ label, isActive }: { label: string; isActive: boolean }) {
  return (
    <View style={styles.status}>
      <View style={[styles.dot, !isActive && styles.inactiveDot]} />
      <Text style={[styles.statusText, !isActive && styles.inactiveText]}>{label}</Text>
    </View>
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
  inactiveDot: {
    backgroundColor: colors.slate,
  },
  statusText: {
    fontSize: 14,
    fontWeight: '600',
    color: colors.red,
  },
  inactiveText: {
    color: colors.slate,
  },
  question: {
    fontFamily: fonts.bold,
    fontSize: 26,
    color: colors.ink,
  },
  buttons: {
    marginTop: 14,
    flexDirection: 'row',
    gap: 10,
  },
  button: {
    flex: 1,
  },
});
