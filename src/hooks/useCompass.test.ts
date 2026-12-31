import { act, renderHook } from '@testing-library/react-native';
import * as Location from 'expo-location';
import { guide } from '../services/guide';
import { readHeading, useCompass } from './useCompass';

jest.mock('expo-location', () => ({ watchHeadingAsync: jest.fn() }));
jest.mock('../services/guide', () => ({ guide: { setHeading: jest.fn() } }));

const watchHeading = jest.mocked(Location.watchHeadingAsync);
const setHeading = jest.mocked(guide.setHeading);
beforeEach(() => jest.clearAllMocks());

test('says how far the compass can be trusted', () => {
  const heading = { trueHeading: 80, magHeading: 90 };
  expect(readHeading({ ...heading, accuracy: 3 })).toEqual({ bearing: 80, isRough: false });
  expect(readHeading({ ...heading, accuracy: 1 })).toEqual({ bearing: 80, isRough: true });
  expect(readHeading({ ...heading, accuracy: 0 })).toBeNull();
});

test('works out true north if the phone does not', () => {
  const unknown = { trueHeading: -1, accuracy: 3 };
  expect(readHeading({ ...unknown, magHeading: 90 })).toEqual({ bearing: 80, isRough: false });
  expect(readHeading({ ...unknown, magHeading: 4 })).toEqual({ bearing: 354, isRough: false });
});

test('listens only while something is followed, and forgets the heading after that', async () => {
  const remove = jest.fn();
  watchHeading.mockResolvedValue({ remove });
  const { rerender } = await renderHook(
    ({ isNeeded }: { isNeeded: boolean }) => useCompass(isNeeded),
    { initialProps: { isNeeded: false } }
  );
  expect(watchHeading).not.toHaveBeenCalled();
  await rerender({ isNeeded: true });
  const report = watchHeading.mock.calls[0]![0];
  report({ trueHeading: 80, magHeading: 90, accuracy: 3 });
  expect(setHeading).toHaveBeenLastCalledWith({ bearing: 80, isRough: false });

  await rerender({ isNeeded: false });
  await act(async () => {});
  expect(remove).toHaveBeenCalledTimes(1);
  report({ trueHeading: 100, magHeading: 110, accuracy: 3 });
  expect(setHeading).toHaveBeenLastCalledWith(null);
});

test('does without a compass if the phone has none', async () => {
  watchHeading.mockRejectedValue(new Error('No compass'));
  await renderHook(() => useCompass(true));
  await act(async () => {});
  expect(setHeading).not.toHaveBeenCalledWith(expect.objectContaining({ isRough: false }));
});
