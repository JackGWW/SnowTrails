import { act, renderHook } from '@testing-library/react-native';
import { track } from '../services/telemetry';
import { useMapOpening } from './useMapOpening';

jest.mock('../services/telemetry', () => ({ track: jest.fn() }));

const position = { latitude: 44.52, longitude: -80.35 };

/** Opens the map, with a location that arrives when `find` is called. */
async function setUp({ hasPermission }: { hasPermission: boolean }) {
  let find: (isInBounds: boolean) => void = () => {};
  const user = {
    hasPermission: jest.fn(async () => hasPermission),
    locate: jest.fn(
      () =>
        new Promise<{ position: typeof position; isInBounds: boolean }>((resolve) => {
          find = (isInBounds) => resolve({ position, isInBounds });
        })
    ),
  };
  const camera = { showUser: jest.fn() };
  const onOpen = jest.fn();
  const { result, unmount } = await renderHook(() => useMapOpening({ user, camera, onOpen }));
  return {
    user,
    camera,
    onOpen,
    unmount,
    load: () => act(async () => result.current.handleMapLoaded()),
    fail: () => act(async () => result.current.handleMapLoadingError()),
    find: (isInBounds = true) => act(async () => find(isInBounds)),
  };
}

const wait = (ms: number) => act(async () => jest.advanceTimersByTime(ms));

beforeEach(() => {
  jest.useFakeTimers();
  jest.mocked(track).mockClear();
});
afterEach(() => jest.useRealTimers());

test('opens as soon as the map has loaded, and only once', async () => {
  const map = await setUp({ hasPermission: true });
  expect(map.onOpen).not.toHaveBeenCalled();

  await map.load();
  expect(map.onOpen).toHaveBeenCalledWith({ isLoaded: true });

  await map.load();
  await wait(10000);
  expect(map.onOpen).toHaveBeenCalledTimes(1);
  expect(track).not.toHaveBeenCalledWith('map_load_timed_out', expect.anything());
});

test('opens anyway if the map never loads', async () => {
  const map = await setUp({ hasPermission: true });
  await wait(7900);
  expect(map.onOpen).not.toHaveBeenCalled();

  await wait(200);
  expect(map.onOpen).toHaveBeenCalledWith({ isLoaded: false });
  expect(track).toHaveBeenCalledWith('map_load_timed_out', {
    duration_ms: expect.any(Number),
    has_failed: false,
  });
});

test('waits less once a download has failed, however many do', async () => {
  const map = await setUp({ hasPermission: true });
  await map.fail();
  await wait(2000);
  await map.fail();
  expect(map.onOpen).not.toHaveBeenCalled();

  await wait(600);
  expect(map.onOpen).toHaveBeenCalledWith({ isLoaded: false });
});

test('a late failure does not extend the wait', async () => {
  const map = await setUp({ hasPermission: true });
  await wait(7500);
  await map.fail();
  await wait(600);
  expect(map.onOpen).toHaveBeenCalledTimes(1);
});

test('finds the user behind the loading screen if it may', async () => {
  const map = await setUp({ hasPermission: true });
  await map.find();
  expect(map.camera.showUser).toHaveBeenCalledWith(position, { isAnimated: false });

  await map.load();
  expect(map.user.locate).toHaveBeenCalledTimes(1);
});

test('only asks for permission once the map is open, and then glides to the user', async () => {
  const map = await setUp({ hasPermission: false });
  await wait(500);
  expect(map.user.locate).not.toHaveBeenCalled();

  await map.load();
  await map.find();
  expect(map.camera.showUser).toHaveBeenCalledWith(position, { isAnimated: true });
});

test('stays where it is for someone away from the trails', async () => {
  const map = await setUp({ hasPermission: true });
  await map.load();
  await map.find(false);
  expect(map.camera.showUser).not.toHaveBeenCalled();
});

test('does nothing after it has been taken away', async () => {
  const map = await setUp({ hasPermission: true });
  await map.unmount();
  await wait(10000);
  expect(map.onOpen).not.toHaveBeenCalled();
});
