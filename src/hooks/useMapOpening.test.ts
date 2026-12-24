import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { saveOfflineMap } from '../services/offlineMap';
import { track } from '../services/telemetry';
import { useMapOpening } from './useMapOpening';

jest.mock('../services/offlineMap', () => ({ saveOfflineMap: jest.fn() }));
jest.mock('../services/telemetry', () => ({ track: jest.fn() }));

const position = { latitude: 44.52, longitude: -80.35 };

/** Opens the map, with a location that arrives when `find` is called. */
async function setUp({ isQuiet }: { isQuiet: boolean }) {
  let find: (isInBounds: boolean) => void = () => {};
  const user = {
    canLocateQuietly: jest.fn(async () => isQuiet),
    locate: jest.fn(
      () =>
        new Promise<{ position: typeof position; isInBounds: boolean }>((resolve) => {
          find = (isInBounds) => resolve({ position, isInBounds });
        })
    ),
  };
  const camera = { showUser: jest.fn() };
  const onOpen = jest.fn();
  let handleAppState: (state: AppStateStatus) => void = () => {};
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_, listener) => {
    handleAppState = listener as typeof handleAppState;
    return { remove: jest.fn() };
  });
  const { result, rerender, unmount } = await renderHook(
    ({ isUncovered }: { isUncovered: boolean }) =>
      useMapOpening({ user, camera, isUncovered, onOpen }),
    { initialProps: { isUncovered: false } }
  );
  return {
    user,
    camera,
    onOpen,
    unmount,
    uncover: () => rerender({ isUncovered: true }),
    setAppState: (state: AppStateStatus) => act(async () => handleAppState(state)),
    load: () => act(async () => result.current.handleMapLoaded()),
    fail: () => act(async () => result.current.handleMapLoadingError()),
    find: (isInBounds = true) => act(async () => find(isInBounds)),
  };
}

const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
});
afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

test('opens as soon as the map has loaded, and only once', async () => {
  const map = await setUp({ isQuiet: true });
  expect(map.onOpen).not.toHaveBeenCalled();

  await map.load();
  expect(map.onOpen).toHaveBeenCalledTimes(1);

  await map.load();
  await wait(10000);
  expect(map.onOpen).toHaveBeenCalledTimes(1);
  expect(track).not.toHaveBeenCalledWith('map_load_timed_out', expect.anything());
});

test('opens anyway if the map never loads', async () => {
  const map = await setUp({ isQuiet: true });
  await wait(7900);
  expect(map.onOpen).not.toHaveBeenCalled();

  await wait(200);
  expect(map.onOpen).toHaveBeenCalledTimes(1);
  expect(track).toHaveBeenCalledWith('map_load_timed_out', {
    duration_ms: expect.any(Number),
    has_failed: false,
  });
});

test('saves the map for offline use once it has loaded, however late', async () => {
  const map = await setUp({ isQuiet: true });
  await wait(8000);
  expect(saveOfflineMap).not.toHaveBeenCalled();

  await map.load();
  await map.load();
  expect(saveOfflineMap).toHaveBeenCalledTimes(1);
});

test('waits less once a download has failed, however many do', async () => {
  const map = await setUp({ isQuiet: true });
  await map.fail();
  await wait(2000);
  await map.fail();
  expect(map.onOpen).not.toHaveBeenCalled();

  await wait(600);
  expect(map.onOpen).toHaveBeenCalledTimes(1);
});

test('a late failure does not extend the wait', async () => {
  const map = await setUp({ isQuiet: true });
  await wait(7500);
  await map.fail();
  await wait(600);
  expect(map.onOpen).toHaveBeenCalledTimes(1);
});

test('finds the user behind the loading screen if nothing has to be asked', async () => {
  const map = await setUp({ isQuiet: true });
  await map.find();
  expect(map.camera.showUser).toHaveBeenCalledWith(position, { isAnimated: false });

  await map.load();
  await map.uncover();
  expect(map.user.locate).toHaveBeenCalledTimes(1);
});

test('asks for permission once nothing covers the map, and then glides to the user', async () => {
  const map = await setUp({ isQuiet: false });
  await wait(500);
  expect(map.user.locate).not.toHaveBeenCalled();

  await map.load();
  expect(map.user.locate).not.toHaveBeenCalled();

  await map.uncover();
  await map.find();
  expect(map.camera.showUser).toHaveBeenCalledWith(position, { isAnimated: true });
});

test('stays where it is for someone away from the trails', async () => {
  const map = await setUp({ isQuiet: true });
  await map.load();
  await map.find(false);
  expect(map.camera.showUser).not.toHaveBeenCalled();
});

test('does nothing after it has been taken away', async () => {
  const map = await setUp({ isQuiet: true });
  await map.unmount();
  await wait(10000);
  expect(map.onOpen).not.toHaveBeenCalled();
});

test('does not count time in the background', async () => {
  const map = await setUp({ isQuiet: true });
  await wait(5000);
  await map.setAppState('background');
  await wait(60000);
  expect(map.onOpen).not.toHaveBeenCalled();

  await map.setAppState('active');
  await wait(7900);
  expect(map.onOpen).not.toHaveBeenCalled();
  await wait(200);
  expect(map.onOpen).toHaveBeenCalledTimes(1);
  expect(track).toHaveBeenCalledWith('map_load_timed_out', {
    duration_ms: 13000,
    has_failed: false,
  });
});

test('a download that fails in the background does not open the map there', async () => {
  const map = await setUp({ isQuiet: true });
  await map.setAppState('background');
  await map.fail();
  await wait(60000);
  expect(map.onOpen).not.toHaveBeenCalled();

  await map.setAppState('active');
  await wait(2600);
  expect(map.onOpen).toHaveBeenCalledTimes(1);
});
