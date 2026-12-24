import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { uploadPending } from '../services/RecordingUploadService';
import { usePendingUploads } from './usePendingUploads';

jest.mock('../services/RecordingUploadService', () => ({ uploadPending: jest.fn() }));

test('uploads once the map is there, and whenever the user comes back', async () => {
  const remove = jest.fn();
  let changeState: (state: AppStateStatus) => void = () => {};
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    changeState = listener as typeof changeState;
    return { remove } as never;
  });

  const { rerender, unmount } = await renderHook(usePendingUploads, { initialProps: false });
  expect(uploadPending).not.toHaveBeenCalled();

  await rerender(true);
  expect(uploadPending).toHaveBeenCalledTimes(1);

  await act(async () => changeState('background'));
  expect(uploadPending).toHaveBeenCalledTimes(1);
  await act(async () => changeState('active'));
  expect(uploadPending).toHaveBeenCalledTimes(2);

  await unmount();
  expect(remove).toHaveBeenCalledTimes(1);
});
