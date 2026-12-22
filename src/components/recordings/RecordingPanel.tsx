import { useState } from 'react';
import { Alert, Linking, type Animated, type LayoutChangeEvent } from 'react-native';
import { useElapsedSeconds, useRecording } from '../../hooks/useRecording';
import { recorder, reportRecordingError } from '../../services/recording';
import { uploadRecording } from '../../services/RecordingUploadService';
import { generateRecordingName } from '../../utils/recordingNameGenerator';
import { RecordingControls, RecordingStatsBar, showToast } from '../map';
import SaveRecordingModal from './SaveRecordingModal';

interface Props {
  /** Recording can only start on the trail map. */
  canStart: boolean;
  controlsHidden: boolean;
  barTranslateY: Animated.AnimatedInterpolation<number>;
  buttonsTranslateY: Animated.AnimatedInterpolation<number>;
  onBarLayout: (event: LayoutChangeEvent) => void;
  onStarted: () => void;
  onSaved: () => void;
}

/** Everything for making a recording: the buttons, the live stats and the save form. */
export default function RecordingPanel({
  canStart,
  controlsHidden,
  barTranslateY,
  buttonsTranslateY,
  onBarLayout,
  onStarted,
  onSaved,
}: Props) {
  const { session } = useRecording();
  const elapsedTime = useElapsedSeconds(session);
  const [isSaveOpen, setIsSaveOpen] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [hasSaveFailed, setHasSaveFailed] = useState(false);

  const stats = {
    distance: session?.distance ?? 0,
    elevationGain: session?.elevationGain ?? 0,
    elapsedTime,
  };

  const handleStart = async () => {
    if (!canStart) {
      showToast('info', 'Outside map area', 'Recording is only available within the trail area');
      return;
    }
    const result = await recorder.start();
    if (result === 'started') {
      onStarted();
    } else if (result === 'permission-denied') {
      Alert.alert(
        'Location Permission Required',
        'Location access is required to record your snowshoe route.',
        [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Open Settings', onPress: () => void Linking.openSettings() },
        ]
      );
    } else {
      showToast('error', 'Failed to start recording', 'Could not start location tracking');
    }
  };

  const handleResume = async () => {
    if (!(await recorder.resume())) showToast('error', 'Failed to resume recording');
  };

  const handleDelete = () => {
    Alert.alert('Delete Recording', 'Delete this recording? This cannot be undone.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          try {
            const route = await recorder.discard();
            if (route) void uploadRecording(route);
          } catch (error) {
            reportRecordingError(error, 'discard');
            showToast('error', 'Could not delete your recording', 'Please try again');
          }
        },
      },
    ]);
  };

  const handleSave = async (name: string) => {
    setIsSaving(true);
    setHasSaveFailed(false);
    try {
      const route = await recorder.finish(name);
      void uploadRecording(route);
      setIsSaveOpen(false);
      onSaved();
    } catch (error) {
      reportRecordingError(error, 'finish');
      setHasSaveFailed(true);
    }
    setIsSaving(false);
  };

  return (
    <>
      {!controlsHidden && (
        <RecordingControls
          status={session?.status ?? null}
          onStart={handleStart}
          onPause={() => void recorder.pause()}
          onResume={handleResume}
          onDelete={handleDelete}
          onSave={() => setIsSaveOpen(true)}
          translateY={buttonsTranslateY}
        />
      )}
      <RecordingStatsBar
        {...stats}
        isHidden={session === null}
        translateY={barTranslateY}
        onLayout={onBarLayout}
      />
      {session && (
        <SaveRecordingModal
          visible={isSaveOpen}
          defaultName={generateRecordingName(session.startedAt)}
          stats={stats}
          onSave={handleSave}
          onCancel={() => setIsSaveOpen(false)}
          isSaving={isSaving}
          hasFailed={hasSaveFailed}
        />
      )}
    </>
  );
}
