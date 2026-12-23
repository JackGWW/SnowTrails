import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Alert } from 'react-native';
import { recorder } from '../../services/recording';
import { uploadRecording } from '../../services/RecordingUploadService';
import { sampleAt } from '../../test/fixtures';
import { showToast } from '../map';
import RecordingPanel from './RecordingPanel';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('expo-crypto', () => ({ randomUUID: () => 'test-recording' }));
jest.mock('react-native-keyboard-controller', () =>
  jest.requireActual('react-native-keyboard-controller/jest')
);
jest.mock('react-native-worklets', () =>
  jest.requireActual('react-native-worklets/src/mock')
);
jest.mock('react-native-reanimated', () => jest.requireActual('react-native-reanimated/mock'));
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('react-native-safe-area-context/jest/mock').default
);
jest.mock('../../services/LocationTracker', () => ({
  subscribeToLocationUpdates: jest.fn(),
  requestLocationPermission: async () => true,
  isTrackingActive: async () => true,
  startTracking: async () => true,
  stopTracking: async () => {},
}));
jest.mock('../../services/RecordingUploadService', () => ({ uploadRecording: jest.fn() }));
jest.mock('../map', () => ({ showToast: jest.fn() }));

/** Presses a button and waits for what it started. */
const press = (name: string) =>
  act(async () => {
    await fireEvent.press(screen.getByRole('button', { name }));
    await new Promise(setImmediate);
  });

async function renderPanel() {
  const onSaved = jest.fn();
  await render(
    <RecordingPanel
      canStart
      isHidden={false}
      onHeightChange={() => {}}
      onOpenHistory={() => {}}
      onStarted={() => {}}
      onSaved={onSaved}
    />
  );
  await act(() => recorder.ready);
  return onSaved;
}

test('a failed save keeps the route, so it can be saved again', async () => {
  const onSaved = await renderPanel();
  await press('Record route');
  await act(async () => {
    for (let i = 0; i < 5; i++) {
      await recorder.handleLocations([sampleAt(i * 5, Date.now() + i * 5000)]);
    }
  });
  await press('Pause');
  await press('Finish');
  await fireEvent.changeText(screen.getByDisplayValue(/Snowshoe$/), '  River loop ');

  jest.spyOn(recorder, 'finish').mockRejectedValueOnce(new Error('disk full'));
  await press('Save recording');
  expect(screen.getByText(/Your route is still here/)).toBeTruthy();
  expect(onSaved).not.toHaveBeenCalled();
  expect(uploadRecording).not.toHaveBeenCalled();
  expect(recorder.getState().session?.status).toBe('paused');

  await press('Save recording');
  expect(recorder.finish).toHaveBeenLastCalledWith('River loop');
  expect(onSaved).toHaveBeenCalledTimes(1);
  expect(uploadRecording).toHaveBeenCalledTimes(1);
  expect(recorder.getState().session).toBeNull();
  expect(screen.getByRole('button', { name: 'Record route' })).toBeTruthy();
});

test('a failed delete says so and keeps the recording', async () => {
  await renderPanel();
  await press('Record route');
  await press('Pause');

  jest.spyOn(recorder, 'discard').mockRejectedValueOnce(new Error('locked'));
  const alert = jest.spyOn(Alert, 'alert');
  await press('Delete recording');
  const confirm = alert.mock.lastCall?.[2]?.find(({ text }) => text === 'Delete');
  await act(async () => confirm?.onPress?.());

  expect(showToast).toHaveBeenCalledWith('error', 'Could not delete your recording', expect.any(String));
  expect(recorder.getState().session?.status).toBe('paused');
});
