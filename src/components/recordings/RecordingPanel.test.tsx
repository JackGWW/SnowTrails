import { createRef, type Ref } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { Alert } from 'react-native';
import { allowReminders, shouldAskAboutReminders } from '../../services/hikeReminders';
import { recorder } from '../../services/recording';
import { uploadRecording } from '../../services/RecordingUploadService';
import { sampleAt } from '../../test/fixtures';
import { showToast } from '../map';
import RecordingPanel, { type RecordingPanelHandle } from './RecordingPanel';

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
jest.mock('../../services/hikeReminders', () => ({
  shouldAskAboutReminders: jest.fn(async () => false),
  allowReminders: jest.fn(async () => {}),
  haveBecomeAllowed: async () => false,
  REMINDER_TITLE: 'Finished your hike?',
  REMINDER_TEXT: 'Your recording is still running.',
  remindIfStill: async () => {},
  remindAfterDriving: async () => {},
  cancelReminders: async () => {},
}));
jest.mock('../../services/RecordingUploadService', () => ({ uploadRecording: jest.fn() }));
jest.mock('expo-sqlite/kv-store', () => ({
  __esModule: true,
  default: { getItemSync: () => null, setItemSync: jest.fn(), removeItemSync: jest.fn() },
}));
jest.mock('../map', () => ({ showToast: jest.fn() }));

afterEach(async () => {
  jest.restoreAllMocks();
  await act(async () => void (await recorder.discard()));
});

/** Presses a button and waits for what it started. */
const press = (name: string) =>
  act(async () => {
    await fireEvent.press(screen.getByRole('button', { name }));
    await new Promise(setImmediate);
  });

async function renderPanel(ref?: Ref<RecordingPanelHandle>) {
  const onSaved = jest.fn();
  await render(
    <RecordingPanel
      ref={ref}
      canStart
      isHidden={false}
      onHeightChange={() => {}}
      onOpenHistory={() => {}}
      onHiking={() => {}}
      onSaved={onSaved}
      onExplore={() => {}}
    />,
    { wrapper: GestureHandlerRootView }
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

test('a route that is started during a pause goes on with the recording', async () => {
  const ref = createRef<RecordingPanelHandle>();
  await renderPanel(ref);
  await press('Record route');
  await press('Pause');
  await act(async () => expect(await ref.current!.start()).toBe(true));
  expect(recorder.getState().session?.status).toBe('recording');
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

describe('a recording that was left on', () => {
  /** Walks for eight minutes, and notices 40 minutes later. */
  async function leaveOn() {
    await press('Record route');
    const start = Date.now();
    await act(async () => {
      for (let i = 0; i < 100; i++) {
        await recorder.handleLocations([sampleAt(i * 10, start + i * 5000)]);
      }
      jest.spyOn(Date, 'now').mockReturnValue(start + 40 * 60_000);
      await recorder.handleLocations([sampleAt(991, start + 40 * 60_000)]);
    });
  }

  test('asks whether the hike is over, and only then about saving it', async () => {
    const onSaved = await renderPanel();
    await leaveOn();
    expect(screen.getByText(/^Did you finish at /)).toBeTruthy();
    expect(screen.queryByText('Delete recording')).toBeNull();
    expect(recorder.getState().session?.status).toBe('recording');

    await press('Yes, finish');
    expect(recorder.getState().session?.status).toBe('paused');
    // The time after the hike isn't counted, on the panel or on the form.
    expect(screen.getAllByLabelText(/^Time: 8:/)).toHaveLength(2);
    await press('Close');
    expect(screen.getByText(/^Finished at /)).toBeTruthy();
    expect(screen.getByLabelText(/^Time: 8:/)).toBeTruthy();

    await press('Save');
    await press('Save recording');
    expect(onSaved).toHaveBeenCalledTimes(1);
  });

  test('carries on if they are still hiking', async () => {
    await renderPanel();
    await leaveOn();
    await press('Still hiking');
    expect(screen.queryByText(/^Did you finish/)).toBeNull();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeTruthy();
  });

  test('can be deleted from the save form', async () => {
    await renderPanel();
    await leaveOn();
    await press('Yes, finish');
    const alert = jest.spyOn(Alert, 'alert');
    await act(async () => void fireEvent.press(screen.getAllByText('Delete recording').at(-1)!));
    const confirm = alert.mock.lastCall?.[2]?.find(({ text }) => text === 'Delete');
    await act(async () => confirm?.onPress?.());
    expect(screen.queryByText('Save recording')).toBeNull();
    expect(screen.getByRole('button', { name: 'Record route' })).toBeTruthy();
  });
});

test('offers reminders when the first recording starts', async () => {
  jest.mocked(shouldAskAboutReminders).mockResolvedValueOnce(true);
  await renderPanel();
  await press('Record route');
  await press('Turn on reminders');
  expect(allowReminders).toHaveBeenCalledTimes(1);
  expect(screen.queryByText('Turn on reminders')).toBeNull();
});
