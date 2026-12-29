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
    /** What the phone will say, or has said. */
    reminders: [] as unknown[][],
    metersToTrail: 0,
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
        distanceToTrail: () => phone.metersToTrail,
        reminders: {
          remindIfStill: async (at) => void phone.reminders.push(['still', at]),
          remindAfterDriving: async () => void phone.reminders.push(['drove']),
          cancelReminders: async () => void phone.reminders.push(['cancel']),
        },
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
    distanceToTrail: () => 0,
    reminders: {
      remindIfStill: async () => {},
      remindAfterDriving: async () => {},
      cancelReminders: async () => {},
    },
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

describe('a recording that was left on', () => {
  /** Walks 600 m, sits down for two hours and then drives 5 km. */
  async function forget(recorder: Recorder, phone: ReturnType<typeof createPhone>) {
    await recorder.start();
    await phone.walk(recorder, 0, 600);
    const hikedUntil = phone.now;
    phone.now += 2 * HOUR;
    phone.metersToTrail = 1000;
    for (let meters = 600; meters <= 5600; meters += 50) {
      phone.now += 5000;
      await recorder.handleLocations([sampleAt(meters, phone.now)]);
    }
    return hikedUntil;
  }

  test('is noticed from the clock alone when the phone lies still', async () => {
    const phone = createPhone();
    const recorder = await phone.launch();
    await recorder.start();
    await phone.walk(recorder, 0, 600);
    phone.now += HOUR / 4;
    expect(recorder.getHikeEnd()).toBeNull();
    phone.now += HOUR / 2;
    expect(recorder.getHikeEnd()?.reason).toBe('still');
    await phone.walk(recorder, 605, 1100);
    expect(recorder.getHikeEnd()).toBeNull();
  });

  test('sends a reminder on driving off, and takes it back on finishing', async () => {
    const phone = createPhone();
    const recorder = await phone.launch();
    const hikedUntil = await forget(recorder, phone);

    const end = recorder.getHikeEnd()!;
    expect(end.reason).toBe('drove');
    expect(Math.abs(end.time - hikedUntil)).toBeLessThan(90_000);
    expect(phone.reminders.filter(([kind]) => kind === 'drove')).toEqual([['drove']]);
    expect(phone.events).toContainEqual(['drive_noticed']);

    await recorder.finish('Hike');
    expect(phone.reminders.at(-1)).toEqual(['cancel']);
  });

  test('is saved up to the end of the hike', async () => {
    const phone = createPhone();
    const recorder = await phone.launch();
    await forget(recorder, phone);
    const end = recorder.getHikeEnd()!;
    await recorder.endHike();
    expect(phone.isTracking).toBe(false);
    expect(recorder.getHikeEnd()?.time).toBe(end.time);
    const route = await recorder.finish('Hike');

    expect(route.stats.distance).toBeGreaterThan(500);
    expect(route.stats.distance).toBeLessThan(620);
    expect(route.stats.elapsedTime).toBe(Math.floor((end.time - START_TIME) / 1000));
    expect(route.coordinates.at(-1)!.timestamp).toBeLessThanOrEqual(end.time);
    const [summary] = await phone.store.listRecordings();
    const saved = await phone.store.getRecording(summary!.id);
    expect(saved).toMatchObject({ stats: route.stats, coordinates: route.coordinates });
  });

  test('keeps the whole route if saving fails, and if they carry on', async () => {
    const phone = createPhone();
    const recorder = await phone.launch();
    await forget(recorder, phone);
    const { coordinates } = recorder.getState();
    jest.spyOn(phone.store, 'finishSession').mockRejectedValueOnce(new Error('disk full'));
    await expect(recorder.finish('Hike')).rejects.toThrow();
    expect(recorder.getState().coordinates).toBe(coordinates);
    expect(recorder.getHikeEnd()?.reason).toBe('drove');

    await recorder.resume();
    expect(elapsed(recorder, phone.now)).toBe(Math.floor((phone.now - START_TIME) / 1000));
    const route = await recorder.finish('Hike');
    expect(route.coordinates).toEqual(coordinates);
    const [summary] = await phone.store.listRecordings();
    expect((await phone.store.getRecording(summary!.id))?.coordinates).toEqual(coordinates);
  });

  test('carries on when they say they are still hiking', async () => {
    const phone = createPhone();
    const recorder = await phone.launch();
    await forget(recorder, phone);
    const { coordinates } = recorder.getState();
    recorder.keepRecording();
    expect(recorder.getHikeEnd()).toBeNull();
    expect(recorder.getState()).toMatchObject({ session: { status: 'recording' }, coordinates });
    expect(phone.events).toContainEqual(['hike_end_dismissed', { reason: 'drove' }]);
    // The old reminders go, and new ones count from now.
    expect(phone.reminders.slice(-2)).toEqual([['cancel'], ['still', phone.now]]);
  });

  test('is still noticed after the app was closed', async () => {
    const phone = createPhone();
    const before = await phone.launch();
    await forget(before, phone);
    const end = before.getHikeEnd()!;
    phone.now += 5 * HOUR;
    const after = await phone.launch();
    expect(after.getState().session?.status).toBe('paused');
    // Only recorded points are left to work it out from, and not every location.
    expect(after.getHikeEnd()?.reason).toBe('drove');
    const { time } = after.getHikeEnd()!;
    expect(Math.abs(time - end.time)).toBeLessThan(30_000);

    // Now that the recording has been stopped there, that is where it stays.
    const later = await phone.launch();
    expect(later.getHikeEnd()?.time).toBe(time);
    const route = await later.finish('Hike');
    expect(route.coordinates.at(-1)!.timestamp).toBeLessThanOrEqual(time);
    expect(route.stats.elapsedTime).toBe(Math.floor((time - START_TIME) / 1000));
  });

  test('does not ask again after a restart when they said they were still hiking', async () => {
    const phone = createPhone();
    const before = await phone.launch();
    await forget(before, phone);
    before.keepRecording();
    phone.metersToTrail = 0;
    await phone.walk(before, 5605, 6200);
    phone.now += 5 * 60_000;
    const after = await phone.launch();
    expect(after.getState().session?.status).toBe('recording');
    expect(after.getHikeEnd()).toBeNull();

    // Even when it was too long ago to carry on, nothing is cut from the route.
    phone.now += 20 * 60_000;
    const later = await phone.launch();
    expect(later.getState().session?.status).toBe('paused');
    expect(later.getHikeEnd()).toBeNull();
  });

  test('nor when they were driving faster than a route keeps up with', async () => {
    const phone = createPhone();
    const before = await phone.launch();
    await before.start();
    await phone.walk(before, 0, 600);
    phone.metersToTrail = 1000;
    const drive = async (from: number, to: number) => {
      for (let meters = from; meters <= to; meters += 44) {
        phone.now += 2000;
        await before.handleLocations([sampleAt(meters, phone.now)]);
      }
    };
    await drive(600, 2300);
    expect(before.getHikeEnd()?.reason).toBe('drove');
    before.keepRecording();
    // The route only catches up once they stop.
    for (let i = 0; i < 90; i++) {
      phone.now += 2000;
      await before.handleLocations([sampleAt(2300, phone.now)]);
    }
    expect((await phone.launch()).getHikeEnd()).toBeNull();
  });

  test('still notices driving home after a rest and a restart', async () => {
    const phone = createPhone();
    const before = await phone.launch();
    await before.start();
    await phone.walk(before, 0, 600);
    phone.now += 40 * 60_000;
    await before.handleLocations([sampleAt(600, phone.now)]);
    before.keepRecording();
    const after = await phone.launch();
    phone.metersToTrail = 1000;
    for (let meters = 600; meters <= 2600; meters += 50) {
      phone.now += 5000;
      await after.handleLocations([sampleAt(meters, phone.now)]);
    }
    expect(after.getHikeEnd()?.reason).toBe('drove');
  });

  test('still asks after a restart during a drive that the route leaves out', async () => {
    const phone = createPhone();
    const before = await phone.launch();
    await before.start();
    await phone.walk(before, 0, 600);
    phone.metersToTrail = 1000;
    const drive = async (recorder: Recorder, from: number, to: number) => {
      for (let meters = from; meters <= to; meters += 44) {
        phone.now += 2000;
        await recorder.handleLocations([sampleAt(meters, phone.now)]);
      }
    };
    await drive(before, 600, 2700);
    const end = before.getHikeEnd();
    expect(end?.reason).toBe('drove');
    const after = await phone.launch();
    expect(after.getHikeEnd()).toEqual(end);
    await drive(after, 2700, 5000);
    expect(after.getHikeEnd()).toEqual(end);
    expect(phone.reminders.filter(([kind]) => kind === 'drove')).toHaveLength(1);

    phone.metersToTrail = 0;
    await phone.walk(after, 5000, 5700);
    expect(after.getHikeEnd()).toBeNull();
    expect((await phone.launch()).getHikeEnd()).toBeNull();
  });

  test('a phone whose clock is slow loses nothing when paused', async () => {
    const phone = createPhone();
    const recorder = await phone.launch();
    await recorder.start();
    await phone.walk(recorder, 0, 600);
    phone.now -= 2 * 60_000;
    await recorder.pause();
    expect((await phone.launch()).getHikeEnd()).toBeNull();
  });

  test('an old location after resuming is not a long rest', async () => {
    const phone = createPhone();
    const recorder = await phone.launch();
    await recorder.start();
    await phone.walk(recorder, 0, 600);
    await recorder.pause();
    phone.now += HOUR;
    await recorder.resume();
    await recorder.handleLocations([sampleAt(605, phone.now - (40 * HOUR) / 60)]);
    await phone.walk(recorder, 605, 610);
    expect(recorder.getHikeEnd()).toBeNull();
  });

  test('sends no reminders before the hike, not even after a pause', async () => {
    const phone = createPhone();
    const recorder = await phone.launch();
    await recorder.start();
    await phone.walk(recorder, 0, 50);
    await recorder.pause();
    await recorder.resume();
    phone.metersToTrail = 1000;
    for (let meters = 50; meters <= 5000; meters += 50) {
      phone.now += 5000;
      await recorder.handleLocations([sampleAt(meters, phone.now)]);
    }
    expect(recorder.getHikeEnd()).toBeNull();
    expect(phone.reminders).toEqual([['cancel']]);
  });

  test('does not upload the drive home when it is deleted', async () => {
    const phone = createPhone();
    const recorder = await phone.launch();
    await forget(recorder, phone);
    const { time } = recorder.getHikeEnd()!;
    const route = await recorder.discard();
    expect(route!.coordinates.at(-1)!.timestamp).toBeLessThanOrEqual(time);
  });

  test('counts only the time since it was resumed as lying still', async () => {
    const phone = createPhone();
    const recorder = await phone.launch();
    await recorder.start();
    await phone.walk(recorder, 0, 600);
    await recorder.pause();
    phone.now += 3 * HOUR;
    await recorder.resume();
    // Nor does closing the app bring back the time before it.
    expect((await phone.launch()).getHikeEnd()).toBeNull();
    await phone.walk(recorder, 605, 700);
    expect(recorder.getHikeEnd()).toBeNull();
    phone.now += HOUR;
    expect(recorder.getHikeEnd()?.reason).toBe('still');
    const { stats } = await recorder.finish('Hike');
    expect(stats.elapsedTime).toBeLessThan(720);
    expect(stats.elapsedTime).toBeGreaterThan(600);
  });
});

test('restarts tracking to post the notification again, but only while recording', async () => {
  const phone = createPhone();
  const recorder = await phone.launch();
  await recorder.repostNotification();
  expect(phone.isTracking).toBe(false);

  await recorder.start();
  phone.isTracking = false;
  await recorder.repostNotification();
  expect(phone.isTracking).toBe(true);

  await recorder.pause();
  await recorder.repostNotification();
  expect(phone.isTracking).toBe(false);
});
