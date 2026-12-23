import { useState } from 'react';
import { Alert, Linking } from 'react-native';
import { useElapsedSeconds, useRecording } from '../../hooks/useRecording';
import { recorder, reportRecordingError } from '../../services/recording';
import { uploadRecording } from '../../services/RecordingUploadService';
import { track } from '../../services/telemetry';
import { generateRecordingName } from '../../utils/recordingNameGenerator';
import { showToast } from '../map';
import RecordingControls from './RecordingControls';
import SaveRecordingModal from './SaveRecordingModal';

interface Props {
  /** Recording can only start on the trail map. */
  canStart: boolean;
  /** Makes way for another panel. Recording carries on. */
  isHidden: boolean;
  onHeightChange: (height: number) => void;
  onOpenHistory: () => void;
  onStarted: () => void;
  onSaved: () => void;
}

/** Everything for making a recording: the buttons, the live stats and the save form. */
export default function RecordingPanel({
  canStart,
  isHidden,
  onHeightChange,
  onOpenHistory,
  onStarted,
  onSaved,
}: Props) {
  const { session, coordinates } = useRecording();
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
      track('recording_start_failed', { reason: 'outside-map' });
      showToast('info', 'Outside map area', 'Recording is only available within the trail area');
      return;
    }
    const result = await recorder.start();
    if (result === 'started') {
      onStarted();
      return;
    }
    track('recording_start_failed', { reason: result });
    if (result === 'permission-denied') {
      Alert.alert(
        'Location Permission Required',
        'Location access is required to record your snowshoe route.',
        [
          { text: 'Cancel', style: 'cancel' },
          {
            text: 'Open Settings',
            onPress: () => {
              track('location_settings_opened');
              void Linking.openSettings();
            },
          },
        ]
      );
    } else {
      showToast('error', 'Failed to start recording', 'Could not start location tracking');
    }
  };

  const handleResume = async () => {
    if (await recorder.resume()) return;
    track('recording_resume_failed');
    showToast('error', 'Failed to resume recording');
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

  const openSaveForm = () => {
    track('save_form_opened');
    setHasSaveFailed(false);
    setIsSaveOpen(true);
  };

  const cancelSave = () => {
    track('save_form_cancelled');
    setIsSaveOpen(false);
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
      {!isHidden && (
        <RecordingControls
          status={session?.status ?? null}
          stats={stats}
          onStart={handleStart}
          onPause={() => void recorder.pause()}
          onResume={handleResume}
          onFinish={openSaveForm}
          onDelete={handleDelete}
          onOpenHistory={onOpenHistory}
          onHeightChange={onHeightChange}
        />
      )}
      {session && (
        <SaveRecordingModal
          visible={isSaveOpen}
          defaultName={generateRecordingName(session.startedAt)}
          stats={stats}
          route={coordinates}
          onSave={handleSave}
          onCancel={cancelSave}
          isSaving={isSaving}
          hasFailed={hasSaveFailed}
        />
      )}
    </>
  );
}
