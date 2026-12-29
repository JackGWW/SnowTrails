import { openDatabaseAsync } from 'expo-sqlite';
import { coordinateAt, START_TIME } from '../test/fixtures';
import type { Recording, RecordingSession } from '../types';
import { RecordingStore } from './RecordingStore';

let dbCount = 0;
const openNewStore = () => RecordingStore.open(`store-test-${dbCount++}`);

const session: RecordingSession = {
  id: 'a',
  status: 'recording',
  startedAt: START_TIME,
  distance: 20,
  elevationGain: 4,
  accumulatedMs: 0,
  stretchStartedAt: START_TIME,
  lastActivityAt: START_TIME + 5000,
  leftOnMs: 60_000,
  droveAt: START_TIME + 1000,
  stillHiking: { at: START_TIME + 2000, reason: 'drove' },
};

const saved = (id: string, date: number): Recording => ({
  id,
  name: `Hike ${id}`,
  date,
  stats: { distance: 1000, elevationGain: 50, elapsedTime: 3600 },
  coordinates: [coordinateAt(0), coordinateAt(10)],
});

test('restores an unfinished session with every point in order', async () => {
  const store = await openNewStore();
  await store.saveProgress(session, [coordinateAt(0)], 0);
  await store.saveProgress({ ...session, distance: 30 }, [coordinateAt(10), coordinateAt(20)], 1);

  expect(await store.loadSession()).toEqual({
    session: { ...session, distance: 30 },
    coordinates: [coordinateAt(0), coordinateAt(10), coordinateAt(20)],
  });
  expect(await store.listRecordings()).toEqual([]);
});

test('data and schema survive reopening the database', async () => {
  const store = await openNewStore();
  await store.importRecording(saved('a', 1));
  const reopened = await RecordingStore.open(`store-test-${dbCount - 1}`);
  expect(await reopened.getRecording('a')).toEqual(saved('a', 1));
});

test('upgrades a database from before raw altitudes without losing recordings', async () => {
  const db = await openDatabaseAsync('version-1');
  await db.execAsync(`
    CREATE TABLE recordings (
      id TEXT PRIMARY KEY NOT NULL, status TEXT NOT NULL, name TEXT NOT NULL DEFAULT '',
      started_at INTEGER NOT NULL, distance REAL NOT NULL, elevation_gain REAL NOT NULL,
      accumulated_ms INTEGER NOT NULL, stretch_started_at INTEGER, last_activity_at INTEGER NOT NULL
    );
    CREATE TABLE points (
      recording_id TEXT NOT NULL, seq INTEGER NOT NULL, latitude REAL NOT NULL,
      longitude REAL NOT NULL, altitude REAL, accuracy REAL, vertical_accuracy REAL, speed REAL,
      heading REAL, timestamp INTEGER NOT NULL, PRIMARY KEY (recording_id, seq)
    ) WITHOUT ROWID;
    INSERT INTO recordings VALUES ('a', 'saved', 'Hike a', 1, 1000, 50, 3600000, NULL, 1);
    INSERT INTO points VALUES ('a', 0, 44.5, -80.35, 300, 5, 3, 1, NULL, ${START_TIME});
    PRAGMA user_version = 1;`);

  const store = await RecordingStore.open('version-1');
  expect(await store.getRecording('a')).toEqual({ ...saved('a', 1), coordinates: [coordinateAt(0)] });

  const point = { ...coordinateAt(10), rawAltitude: 264 };
  await store.saveProgress({ ...session, id: 'b' }, [point], 0);
  expect((await store.loadSession())?.coordinates).toEqual([point]);
});

test('finishing a session turns it into a saved recording', async () => {
  const store = await openNewStore();
  await store.saveProgress(
    { ...session, status: 'paused', accumulatedMs: 61500, stretchStartedAt: null },
    [coordinateAt(0), coordinateAt(20)],
    0
  );
  await store.finishSession('a', 'Morning Snowshoe');

  expect(await store.loadSession()).toBeNull();
  expect(await store.getRecording('a')).toEqual({
    id: 'a',
    name: 'Morning Snowshoe',
    date: START_TIME,
    stats: { distance: 20, elevationGain: 4, elapsedTime: 61 },
    coordinates: [coordinateAt(0), coordinateAt(20)],
  });
});

test('finishing a session that is not there fails instead of reporting success', async () => {
  const store = await openNewStore();
  await expect(store.finishSession('missing', 'x')).rejects.toThrow('No recording to save');
});

test('lists saved recordings newest first, without their routes', async () => {
  const store = await openNewStore();
  await store.importRecording(saved('old', 1));
  await store.importRecording(saved('new', 2));
  const list = await store.listRecordings();
  expect(list.map((r) => r.id)).toEqual(['new', 'old']);
  expect(list[0]).not.toHaveProperty('coordinates');
});

test('deleting one recording leaves the others intact', async () => {
  const store = await openNewStore();
  await store.importRecording(saved('a', 1));
  await store.importRecording(saved('b', 2));
  await store.deleteRecording('a');
  expect(await store.getRecording('a')).toBeNull();
  expect(await store.getRecording('b')).toEqual(saved('b', 2));
});

test('a failed write changes nothing and does not block later writes', async () => {
  const store = await openNewStore();
  const badPoint = { ...coordinateAt(10), latitude: null as unknown as number };
  await expect(store.saveProgress(session, [coordinateAt(0), badPoint], 0)).rejects.toThrow();
  expect(await store.loadSession()).toBeNull();

  await store.saveProgress(session, [coordinateAt(0)], 0);
  expect((await store.loadSession())?.coordinates).toHaveLength(1);
});

test('overlapping writes are applied one at a time', async () => {
  const store = await openNewStore();
  await Promise.all([1, 2, 3, 4].map((n) => store.importRecording(saved(`r${n}`, n))));
  expect(await store.listRecordings()).toHaveLength(4);
});

test('thins out a long route for its preview but keeps both ends', async () => {
  const store = await openNewStore();
  const long = Array.from({ length: 1000 }, (_, i) => coordinateAt(i));
  await store.importRecording({ ...saved('long', 1), coordinates: long });
  await store.importRecording(saved('short', 2));

  const preview = await store.getRoutePreview('long');
  expect(preview.length).toBeGreaterThan(50);
  expect(preview.length).toBeLessThan(120);
  const { latitude, longitude } = long[999]!;
  expect(preview[0]!.latitude).toBe(long[0]!.latitude);
  expect(preview[preview.length - 1]).toEqual({ latitude, longitude });

  expect(await store.getRoutePreview('short')).toHaveLength(2);
  expect(await store.getRoutePreview('missing')).toEqual([]);
});
