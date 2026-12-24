import Mapbox from '@rnmapbox/maps';
import { MAP_CONFIG, OFFLINE_MAP } from '../utils/mapConfig';
import { allTrails } from '../utils/trails';
import { isMapSaved, saveOfflineMap } from './offlineMap';
import { log, reportError, track } from './telemetry';

jest.mock('@rnmapbox/maps', () => ({
  __esModule: true,
  default: {
    offlineManager: {
      getPacks: jest.fn(),
      getPack: jest.fn(),
      deletePack: jest.fn(),
      createPack: jest.fn(),
    },
  },
}));
jest.mock('expo-sqlite/kv-store', () => {
  const values = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItemSync: (key: string) => values.get(key) ?? null,
      setItemSync: (key: string, value: string) => values.set(key, value),
      removeItemSync: (key: string) => values.delete(key),
    },
  };
});
jest.mock('./telemetry', () => ({ log: jest.fn(), reportError: jest.fn(), track: jest.fn() }));

const manager = Mapbox.offlineManager as jest.Mocked<typeof Mapbox.offlineManager>;
const havePacks = (...packs: { name: string; percentage: number }[]) =>
  manager.getPacks.mockResolvedValue(
    packs.map(({ name, percentage }) => ({ name, status: async () => ({ percentage }) })) as never
  );

beforeEach(() => {
  jest.clearAllMocks();
  manager.createPack.mockResolvedValue();
});

test('downloads the map once', async () => {
  havePacks();
  await saveOfflineMap();
  expect(manager.createPack).toHaveBeenCalledTimes(1);

  havePacks({ name: OFFLINE_MAP.name, percentage: 100 });
  await saveOfflineMap();
  expect(manager.createPack).toHaveBeenCalledTimes(1);
  expect(manager.deletePack).not.toHaveBeenCalled();
});

test('starts an unfinished download again', async () => {
  havePacks({ name: OFFLINE_MAP.name, percentage: 40 });
  await saveOfflineMap();
  expect(isMapSaved()).toBe(false);
  expect(manager.deletePack).toHaveBeenCalledWith(OFFLINE_MAP.name);
  expect(manager.createPack).toHaveBeenCalledTimes(1);
});

test('deletes the map of an older version only once the new one is there', async () => {
  const old = { name: 'trails-0', percentage: 100 };
  havePacks(old);
  await saveOfflineMap();
  expect(manager.createPack).toHaveBeenCalledTimes(1);
  expect(manager.deletePack).not.toHaveBeenCalled();

  havePacks(old, { name: OFFLINE_MAP.name, percentage: 100 });
  await saveOfflineMap();
  expect(manager.deletePack.mock.calls).toEqual([['trails-0']]);
});

describe('a finished download', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  /** Reports 100%, while this much of the map is really stored. */
  async function finish(stored: number) {
    havePacks();
    haveStored(stored);
    await saveOfflineMap();
    const [, onProgress, onError] = manager.createPack.mock.calls[0]!;
    for (const percentage of [50, 100, 100]) {
      onProgress({} as never, { percentage, completedResourceSize: 2048 } as never);
    }
    await jest.advanceTimersByTimeAsync(0);
    return { onError };
  }
  const haveStored = (percentage: number) =>
    manager.getPack.mockResolvedValue({ status: async () => ({ percentage }) } as never);

  test('is used from then on, and reported once', async () => {
    const { onError } = await finish(100);
    expect(isMapSaved()).toBe(true);
    expect(track).toHaveBeenCalledTimes(1);
    expect(track).toHaveBeenCalledWith(
      'offline_map_saved',
      expect.objectContaining({ size_kb: 2 })
    );

    onError!({} as never, { name: OFFLINE_MAP.name, message: 'No connection' });
    expect(log).toHaveBeenCalledWith('warn', expect.any(String), { reason: 'No connection' });
  });

  test('is used only once it is complete, if it turns out to need more', async () => {
    await finish(60);
    expect(isMapSaved()).toBe(false);

    manager.getPack.mockRejectedValueOnce(new Error('Busy'));
    await jest.advanceTimersByTimeAsync(5000);
    expect(isMapSaved()).toBe(false);

    haveStored(100);
    await jest.advanceTimersByTimeAsync(5000);
    expect(isMapSaved()).toBe(true);
    expect(track).toHaveBeenCalledTimes(1);
  });

  test('is not waited for forever', async () => {
    await finish(60);
    await jest.advanceTimersByTimeAsync(10 * 60 * 1000);
    expect(jest.getTimerCount()).toBe(0);
    expect(isMapSaved()).toBe(false);
    expect(track).not.toHaveBeenCalled();
  });
});

test('a failure is reported and goes no further', async () => {
  manager.getPacks.mockRejectedValue(new Error('Broken'));
  await expect(saveOfflineMap()).resolves.toBeUndefined();
  expect(reportError).toHaveBeenCalledTimes(1);
});

test('the saved area has all trails in it', () => {
  const [[east, north], [west, south]] = OFFLINE_MAP.bounds;
  for (const { geometry } of allTrails.features) {
    for (const [longitude, latitude] of geometry.coordinates) {
      expect(longitude! > west && longitude! < east).toBe(true);
      expect(latitude! > south && latitude! < north).toBe(true);
    }
  }
});

test('leaves out the zoom levels that the map cannot show, which are hundreds of megabytes', () => {
  expect(OFFLINE_MAP.minZoom).toBe(MAP_CONFIG.minZoom);
});
