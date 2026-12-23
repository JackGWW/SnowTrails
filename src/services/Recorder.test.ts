import { sampleAt, START_TIME } from '../test/fixtures';
import { getElapsedSeconds, Recorder } from './Recorder';
import { RecordingStore } from './RecordingStore';
import type { TerrainLookup } from './TerrainModel';

const HOUR = 60 * 60 * 1000;

function createPhone() {
  const dbName = `recorder-test-${Math.random()}`;
  let ids = 0;
  const phone = {
    now: START_TIME,
    isTracking: false,
    permission: true,
    canTrack: true,
    battery: 0.8 as number | null,
    trackingDelay: 0,
    errors: [] as string[],
    events: [] as unknown[][],
    terrainHeightAt: undefined as TerrainLookup | undefined,
    store: null as unknown as RecordingStore,
    /** Starts the app. Anything held only in memory by an earlier launch is gone. */
    async launch() {
      phone.store = await RecordingStore.open(dbName);
      const recorder = new Recorder({
        openStore: async () => phone.store,
        tracker: {
          requestLocationPermission: async () => phone.permission,
          isTrackingActive: async () => phone.isTracking,
          startTracking: async () => (phone.isTracking = phone.canTrack),
          // Slower than starting, as on a real phone, where it takes two native calls.
          stopTracking: async () => {
            await new Promise((resolve) => setTimeout(resolve, phone.trackingDelay));
            phone.isTracking = false;
          },
        },
        createId: () => `id-${ids++}`,
        reportError: (_error, operation) => phone.errors.push(operation),
        track: (...event) => phone.events.push(event),
        getBatteryLevel: async () => {
          if (phone.battery === null) throw new Error('No battery');
          return phone.battery;
        },
        terrainHeightAt: phone.terrainHeightAt,
        now: () => phone.now,
      });
      await recorder.ready;
      return recorder;
    },
    /** Walks north at 1 m/s with a fix every 5 seconds. */
    async walk(recorder: Recorder, fromMeters: number, toMeters: number) {
      for (let m = fromMeters; m <= toMeters; m += 5) {
        await recorder.handleLocations([sampleAt(m, phone.now)]);
        phone.now += 5000;
      }
    },
  };
  return phone;
}

/** Lets events that wait for the battery level go out. */
const settle = () => new Promise(setImmediate);

const elapsed = (recorder: Recorder, now: number) => {
  const { session } = recorder.getState();
  return session && getElapsedSeconds(session, now);
};

test('records, pauses, resumes and saves', async () => {
  const phone = createPhone();
  const recorder = await phone.launch();
  expect(await recorder.start()).toBe('started');
  await phone.walk(recorder, 0, 100);
  await recorder.pause();
  expect(phone.isTracking).toBe(false);
  expect(elapsed(recorder, phone.now)).toBe(105);

  phone.now += HOUR;
  expect(elapsed(recorder, phone.now)).toBe(105);

  expect(await recorder.resume()).toBe(true);
  await phone.walk(recorder, 105, 200);
  const route = await recorder.finish('Test hike');

  expect(route.startedAt).toBe(START_TIME);
  expect(route.stats.elapsedTime).toBe(205);
  expect(route.stats.distance).toBeGreaterThan(190);
  // Smoothing can overshoot by a fraction of a millimetre.
  expect(route.stats.distance).toBeLessThan(200.01);
  expect(recorder.getState().session).toBeNull();

  const [summary] = await phone.store.listRecordings();
  expect(summary).toMatchObject({ name: 'Test hike', date: START_TIME, stats: route.stats });
  expect((await phone.store.getRecording(summary!.id))?.coordinates).toEqual(route.coordinates);
});

test('a killed app carries on with the same recording', async () => {
  const phone = createPhone();
  const before = await phone.launch();
  await before.start();
  await phone.walk(before, 0, 100);
  const { session, coordinates } = before.getState();

  phone.now += 60_000;
  const after = await phone.launch();
  expect(after.getState()).toMatchObject({ session, coordinates, wasRecovered: true });

  await after.reconnect();
  await phone.walk(after, 105, 200);
  const route = await after.finish('Recovered');
  expect(route.coordinates.slice(0, coordinates.length)).toEqual(coordinates);
  expect(route.stats.distance).toBeGreaterThan(190);
});

test('climb comes from the terrain and carries on after the app is killed', async () => {
  const phone = createPhone();
  // Rises 1 m for every 5 m walked north. The phone's own altitude stays at 300 m.
  phone.terrainHeightAt = (latitude) => 200 + (latitude - 44.5) * 111_195 * 0.2;
  const before = await phone.launch();
  await before.start();
  await phone.walk(before, 0, 200);

  const after = await phone.launch();
  await after.reconnect();
  await phone.walk(after, 205, 400);
  const { stats, coordinates } = await after.finish('Hill');
  expect(stats.elevationGain).toBeGreaterThan(75);
  expect(stats.elevationGain).toBeLessThanOrEqual(80);
  expect(coordinates.at(-1)).toMatchObject({ rawAltitude: 300 });
});

test('locations delivered before the recording is restored are not lost', async () => {
  const phone = createPhone();
  const before = await phone.launch();
  await before.start();
  await phone.walk(before, 0, 50);
  const count = before.getState().coordinates.length;

  const recorder = new Recorder({
    openStore: async () => phone.store,
    tracker: {
      requestLocationPermission: async () => true,
      isTrackingActive: async () => true,
      startTracking: async () => true,
      stopTracking: async () => {},
    },
    createId: () => 'unused',
    reportError: () => {},
    track: () => {},
    now: () => phone.now,
  });
  await recorder.handleLocations([sampleAt(60, phone.now)]);
  expect(recorder.getState().coordinates).toHaveLength(count + 1);
  expect((await phone.store.loadSession())?.coordinates).toHaveLength(count + 1);
});

test('time and travel after the app was closed are not added to the hike', async () => {
  const phone = createPhone();
  const before = await phone.launch();
  await before.start();
  await phone.walk(before, 0, 100);
  const { coordinates } = before.getState();

  // The OS reports tracking as active after a relaunch, even though nothing was tracked meanwhile.
  expect(phone.isTracking).toBe(true);
  phone.now += 2 * HOUR;
  const after = await phone.launch();
  await after.reconnect();
  await phone.walk(after, 20_000, 20_050);

  expect(after.getState().session?.status).toBe('paused');
  expect(after.getState().coordinates).toEqual(coordinates);
  expect(elapsed(after, phone.now)).toBe(100);
  expect(phone.isTracking).toBe(false);
});

test('a recording that cannot be read is found on the next try', async () => {
  const phone = createPhone();
  const before = await phone.launch();
  await before.start();
  await phone.walk(before, 0, 50);

  const loadSession = jest.spyOn(RecordingStore.prototype, 'loadSession');
  loadSession.mockRejectedValue(new Error('locked'));
  const after = await phone.launch();
  expect(await after.reconnect()).toBe(false);
  expect(phone.isTracking).toBe(false);

  loadSession.mockRestore();
  expect(await after.reconnect()).toBe(true);
  expect(after.getState().session?.status).toBe('recording');
  expect(phone.isTracking).toBe(true);
});

test('tracking always matches the recording, however fast the buttons are pressed', async () => {
  const phone = createPhone();
  phone.trackingDelay = 5;
  const recorder = await phone.launch();
  await recorder.start();

  await Promise.all([recorder.pause(), recorder.resume()]);
  expect(recorder.getState().session?.status).toBe('recording');
  expect(phone.isTracking).toBe(true);

  await recorder.pause();
  await Promise.all([recorder.resume(), recorder.discard()]);
  expect(recorder.getState().session).toBeNull();
  expect(phone.isTracking).toBe(false);
});

test('pauses a recovered recording if tracking cannot be restarted', async () => {
  const phone = createPhone();
  const before = await phone.launch();
  await before.start();
  await phone.walk(before, 0, 100);

  phone.canTrack = false;
  const after = await phone.launch();
  await after.reconnect();
  expect(after.getState().session?.status).toBe('paused');
});

test('stops tracking that has no recording', async () => {
  const phone = createPhone();
  phone.isTracking = true;
  await phone.launch();
  expect(phone.isTracking).toBe(false);
});

test('points that fail to save are kept and written later', async () => {
  const phone = createPhone();
  const recorder = await phone.launch();
  await recorder.start();
  await phone.walk(recorder, 0, 20);

  const saveProgress = jest
    .spyOn(phone.store, 'saveProgress')
    .mockRejectedValue(new Error('disk full'));
  await phone.walk(recorder, 25, 50);
  expect(phone.errors).toEqual(['save']);
  await expect(recorder.finish('x')).rejects.toThrow('disk full');
  expect(recorder.getState().session?.status).toBe('paused');

  saveProgress.mockRestore();
  const { coordinates } = await recorder.finish('Second try');
  const [summary] = await phone.store.listRecordings();
  expect((await phone.store.getRecording(summary!.id))?.coordinates).toEqual(coordinates);
});

test('a discarded recording does not come back', async () => {
  const phone = createPhone();
  const recorder = await phone.launch();
  await recorder.start();
  await phone.walk(recorder, 0, 50);
  expect((await recorder.discard())?.coordinates.length).toBeGreaterThan(0);

  const after = await phone.launch();
  expect(after.getState().session).toBeNull();
  expect(await phone.store.listRecordings()).toEqual([]);
});

test('a recording that fails to delete is still there to delete again', async () => {
  const phone = createPhone();
  const recorder = await phone.launch();
  await recorder.start();
  await phone.walk(recorder, 0, 50);

  jest.spyOn(phone.store, 'deleteRecording').mockRejectedValueOnce(new Error('locked'));
  await expect(recorder.discard()).rejects.toThrow('locked');
  expect(recorder.getState().session?.status).toBe('paused');

  await recorder.discard();
  expect((await phone.launch()).getState().session).toBeNull();
});

test('starting twice at once makes one recording', async () => {
  const phone = createPhone();
  const recorder = await phone.launch();
  await Promise.all([recorder.start(), recorder.start()]);
  expect(recorder.getState().session?.id).toBe('id-0');
});

test.each([
  ['permission', 'permission-denied'],
  ['canTrack', 'tracking-failed'],
] as const)('does not start without %s', async (requirement, result) => {
  const phone = createPhone();
  phone[requirement] = false;
  const recorder = await phone.launch();
  expect(await recorder.start()).toBe(result);
  expect(recorder.getState().session).toBeNull();
});

test('ignores locations while paused', async () => {
  const phone = createPhone();
  const recorder = await phone.launch();
  await recorder.start();
  await phone.walk(recorder, 0, 20);
  await recorder.pause();
  const { coordinates } = recorder.getState();
  await phone.walk(recorder, 25, 100);
  expect(recorder.getState().coordinates).toBe(coordinates);
});

test('reports what happened to a recording, without where it was or its name', async () => {
  const phone = createPhone();
  const recorder = await phone.launch();
  await recorder.start();
  await phone.walk(recorder, 0, 100);
  await recorder.pause();
  phone.now += HOUR;
  await recorder.resume();
  await phone.walk(recorder, 105, 200);
  phone.battery = 0.73;
  const { stats, coordinates } = await recorder.finish('Secret spot');
  await settle();

  expect(phone.events).toEqual([
    ['recording_started'],
    ['recording_paused', { reason: 'user' }],
    ['recording_resumed'],
    [
      'recording_saved',
      {
        distance_m: Math.round(stats.distance),
        elevation_gain_m: Math.round(stats.elevationGain),
        duration_s: 205,
        point_count: coordinates.length,
        sample_count: 41,
        average_accuracy_m: 5,
        // The hour spent paused is not a gap in GPS.
        longest_gap_s: 5,
        was_recovered: false,
        battery_used_percent: 7,
      },
    ],
  ]);
});

test('reports a recording that was cut off by the app closing', async () => {
  const phone = createPhone();
  const before = await phone.launch();
  await before.start();
  await phone.walk(before, 0, 50);
  phone.events = [];
  phone.now += HOUR;

  const after = await phone.launch();
  await after.discard();
  await settle();
  expect(phone.events).toEqual([
    ['recording_recovered', { status: 'recording', minutes_since_activity: 60 }],
    ['recording_paused', { reason: 'stale' }],
    [
      'recording_discarded',
      expect.objectContaining({
        was_recovered: true,
        sample_count: 0,
        battery_used_percent: null,
      }),
    ],
  ]);
});

test('a recording is still reported when the battery level is unavailable', async () => {
  const phone = createPhone();
  phone.battery = null;
  const recorder = await phone.launch();
  await recorder.start();
  await recorder.finish('Hike');
  await settle();
  expect(phone.events.at(-1)).toEqual([
    'recording_saved',
    expect.objectContaining({ battery_used_percent: null }),
  ]);
});

test('a recording that could not be saved is not reported as saved', async () => {
  const phone = createPhone();
  const recorder = await phone.launch();
  await recorder.start();
  jest.spyOn(phone.store, 'finishSession').mockRejectedValueOnce(new Error('disk full'));
  await expect(recorder.finish('Hike')).rejects.toThrow('disk full');
  expect(phone.events).toEqual([['recording_started']]);
});
