import { useState } from 'react';
import { Alert, Linking, Platform } from 'react-native';
import { useHikeEnd } from '../../hooks/useHikeEnd';
import { useElapsedSeconds, useRecording } from '../../hooks/useRecording';
import { allowReminders, shouldAskAboutReminders } from '../../services/hikeReminders';
import { recorder, reportRecordingError } from '../../services/recording';
import { uploadRecording } from '../../services/RecordingUploadService';
import { track } from '../../services/telemetry';
import type { RecordingStats } from '../../types';
import { generateRecordingName } from '../../utils/recordingNameGenerator';
import { showToast } from '../map';
import RecordingControls from './RecordingControls';
import ReminderSheet from './ReminderSheet';
import SaveRecordingModal from './SaveRecordingModal';

interface Props {
  /** Recording can only start on the trail map. */
  canStart: boolean;
  /** Makes way for another panel. Recording carries on. */
  isHidden: boolean;
  onHeightChange: (height: number) => void;
  onOpenHistory: () => void;
  /** They are on the move, so the map should go with them. */
  onHiking: () => void;
  onSaved: () => void;
}

/** Everything for making a recording: the buttons, the live stats and the save form. */
export default function RecordingPanel({
  canStart,
  isHidden,
  onHeightChange,
  onOpenHistory,
  onHiking,
  onSaved,
}: Props) {
  const { session, coordinates } = useRecording();
  const elapsedTime = useElapsedSeconds(session);
  const hikeEnd = useHikeEnd();
  const [isSaveOpen, setIsSaveOpen] = useState(false);
  const [isAskingAboutReminders, setIsAskingAboutReminders] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [hasSaveFailed, setHasSaveFailed] = useState(false);

  const stats: RecordingStats = {
    distance: session?.distance ?? 0,
    elevationGain: session?.elevationGain ?? 0,
    elapsedTime,
  };
  const hike = hikeEnd && recorder.getRouteUntil(hikeEnd.time);

  const handleStart = async () => {
    if (!canStart) {
      track('recording_start_failed', { reason: 'outside-map' });
      showToast('info', 'Outside map area', 'Recording is only available within the trail area');
      return;
    }
    const result = await recorder.start();
    if (result === 'started') {
      onHiking();
      if (await shouldAskAboutReminders()) setIsAskingAboutReminders(true);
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

  const handleAllowReminders = async () => {
    setIsAskingAboutReminders(false);
    const isAllowed = await allowReminders();
    if (isAllowed && Platform.OS === 'android') await recorder.repostNotification();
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
            setIsSaveOpen(false);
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

  const handleEndHike = async () => {
    await recorder.endHike();
    openSaveForm();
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
          stats={hike?.stats ?? stats}
          hikeEndedAt={hikeEnd?.time ?? null}
          onStart={handleStart}
          onPause={() => void recorder.pause()}
          onResume={handleResume}
          onStillHiking={() => {
            recorder.keepRecording();
            onHiking();
          }}
          onEndHike={handleEndHike}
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
          stats={hike?.stats ?? stats}
          route={hike?.coordinates ?? coordinates}
          onSave={handleSave}
          onDelete={handleDelete}
          onCancel={cancelSave}
          isSaving={isSaving}
          hasFailed={hasSaveFailed}
        />
      )}
      <ReminderSheet
        visible={isAskingAboutReminders}
        onAccept={() => void handleAllowReminders()}
        onDecline={() => {
          setIsAskingAboutReminders(false);
          track('reminders_declined');
        }}
      />
    </>
  );
}
