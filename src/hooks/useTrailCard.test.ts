import type Mapbox from '@rnmapbox/maps';
import { act, renderHook } from '@testing-library/react-native';
import { getTrail } from '../utils/trails';
import { useMapCamera } from './useMapCamera';
import { useTrailCard } from './useTrailCard';

jest.mock('@rnmapbox/maps', () => ({ __esModule: true, default: {} }));
jest.mock('react-native-safe-area-context', () =>
  jest.requireActual('react-native-safe-area-context/jest/mock').default
);

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const wait = (seconds: number) => act(async () => jest.advanceTimersByTime(seconds * 1000));

async function openCard({ isRecording = true, isFollowing = true } = {}) {
  const fitBounds = jest.fn();
  const ref = { current: { fitBounds, setCamera: jest.fn() } as unknown as Mapbox.Camera };
  const { result } = await renderHook(() => {
    const camera = useMapCamera(ref);
    return { camera, card: useTrailCard({ camera, isRecording }) };
  });
  if (isFollowing) await act(async () => result.current.camera.followWithCompass());
  await act(async () => result.current.card.open(getTrail('r2r')!));
  return { fitBounds, get: () => result.current };
}

test('makes way for the recording, but not while they use it', async () => {
  const { get } = await openCard();
  await wait(8);
  await act(async () => get().card.handleExplore(300));
  await wait(8);
  expect(get().card.trail).not.toBeNull();
  await wait(3);
  expect(get().card.trail).toBeNull();
});

test('stays open without a recording', async () => {
  const { get } = await openCard({ isRecording: false });
  await act(async () => get().card.handleExplore(300));
  await wait(60);
  expect(get().card.trail).not.toBeNull();
});

test('shows all of the trail while they explore it, and then follows them again', async () => {
  const { get, fitBounds } = await openCard();
  await wait(1);
  expect(fitBounds).not.toHaveBeenCalled();
  await act(async () => {
    // More than once before anything is drawn again.
    get().card.handleExplore(300);
    get().card.handleExplore(300);
  });
  await wait(1);
  expect(fitBounds).toHaveBeenCalledTimes(1);
  expect(get().camera.mode).toBe('off');
  await act(async () => get().card.close());
  expect(get().camera.mode).toBe('compass');
});

test('something that opens over it still knows that the map was following them', async () => {
  const { get } = await openCard();
  await act(async () => get().card.handleExplore(300));
  await act(async () => {
    get().card.close();
    get().camera.saveView();
    get().camera.stopFollowing();
  });
  await act(async () => get().camera.restoreView());
  expect(get().camera.mode).toBe('compass');
});

test('leaves the map alone when it was not following them', async () => {
  const { get, fitBounds } = await openCard({ isFollowing: false });
  await wait(1);
  expect(fitBounds).toHaveBeenCalledTimes(1);
  await act(async () => get().card.handleExplore(300));
  await wait(1);
  expect(fitBounds).toHaveBeenCalledTimes(1);
});
