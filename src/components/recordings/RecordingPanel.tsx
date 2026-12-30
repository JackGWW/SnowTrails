import { useImperativeHandle, useState, type Ref } from 'react';
import { Alert, Linking } from 'react-native';
import { useGuide } from '../../hooks/useGuide';
import { useHikeEnd } from '../../hooks/useHikeEnd';
import { useElapsedSeconds, useRecording } from '../../hooks/useRecording';
import { allowReminders, shouldAskAboutReminders } from '../../services/hikeReminders';
import { recorder, reportRecordingError } from '../../services/recording';
import { uploadRecording } from '../../services/RecordingUploadService';
import { track } from '../../services/telemetry';
import type { LatLng, RecordingStats } from '../../types';
import { generateRecordingName } from '../../utils/recordingNameGenerator';
import { showToast } from '../map';
import RecordingControls from './RecordingControls';
import ReminderSheet from './ReminderSheet';
import SaveRecordingModal from './SaveRecordingModal';

export interface RecordingPanelHandle {
  /** Makes sure that it is recording, whether or not it was before. Returns whether it is. */
  start: () => Promise<boolean>;
}

interface Props {
  ref?: Ref<RecordingPanelHandle>;
  /** Recording can only start on the trail map. */
  canStart: boolean;
  /** Makes way for another panel. Recording carries on. */
  isHidden: boolean;
  onHeightChange: (height: number) => void;
  onOpenHistory: () => void;
  /** They are on the move, so the map should go with them. */
  onHiking: () => void;
  onSaved: () => void;
  /** Shows where on the map a place on the chart is, while they drag along it. */
  onExplore: (spot: LatLng | null) => void;
}

/** Everything for making a recording: the buttons, the live stats and the save form. */
export default function RecordingPanel({
  ref,
  canStart,
  isHidden,
  onHeightChange,
  onOpenHistory,
  onHiking,
  onSaved,
  onExplore,
}: Props) {
  const { session, coordinates } = useRecording();
  const elapsedTime = useElapsedSeconds(session);
  const hikeEnd = useHikeEnd();
  const line = useGuide((state) => state.line);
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

  const handleStart = async (): Promise<boolean> => {
    if (!canStart) {
      track('recording_start_failed', { reason: 'outside-map' });
      showToast('info', 'Outside map area', 'Recording is only available within the trail area');
      return false;
    }
    const result = await recorder.start();
    if (result === 'started') {
      onHiking();
      if (await shouldAskAboutReminders()) setIsAskingAboutReminders(true);
      return true;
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
    return false;
  };

  const handleResume = async (): Promise<boolean> => {
    if (await recorder.resume()) return true;
    track('recording_resume_failed');
    showToast('error', 'Failed to resume recording');
    return false;
  };

  useImperativeHandle(ref, () => ({
    async start() {
      if (!session) return handleStart();
      return session.status === 'recording' || handleResume();
    },
  }));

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
          line={line}
          onStart={() => void handleStart()}
          onPause={() => void recorder.pause()}
          onResume={() => void handleResume()}
          onStillHiking={() => {
            recorder.keepRecording();
            onHiking();
          }}
          onEndHike={handleEndHike}
          onFinish={openSaveForm}
          onDelete={handleDelete}
          onOpenHistory={onOpenHistory}
          onHeightChange={onHeightChange}
          onExplore={onExplore}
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
        onAccept={() => {
          setIsAskingAboutReminders(false);
          void allowReminders();
        }}
        onDecline={() => {
          setIsAskingAboutReminders(false);
          track('reminders_declined');
        }}
      />
    </>
  );
}
