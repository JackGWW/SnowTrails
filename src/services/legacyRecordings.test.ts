import { START_TIME } from '../test/fixtures';
import { importLegacyRecordings } from './legacyRecordings';
import { RecordingStore } from './RecordingStore';

const LIST_KEY = '@snowtrails/recordings_list';
const keyFor = (id: string) => `@snowtrails/recording_${id}`;

/** The shape version 2.3.0 wrote. */
const legacyRecording = (id: string) => ({
  id,
  name: `Hike ${id}`,
  date: START_TIME,
  coordinates: [
    {
      latitude: 44.5,
      longitude: -80.35,
      altitude: 300,
      accuracy: 5,
      horizontalAccuracy: 5,
      verticalAccuracy: 3,
      timestamp: START_TIME,
      speed: 1,
      heading: null,
    },
  ],
  stats: { distance: 1234.5, elevationGain: 67, elapsedTime: 890 },
});

function fakeStorage(entries: Record<string, string>) {
  const data = new Map(Object.entries(entries));
  return {
    data,
    getAllKeys: async () => [...data.keys()],
    getItem: async (key: string) => data.get(key) ?? null,
    removeItem: async (key: string) => void data.delete(key),
  };
}

let dbCount = 0;
const openNewStore = () => RecordingStore.open(`legacy-test-${dbCount++}`);
const failOnError = (error: unknown) => {
  throw error;
};

test('moves recordings across and leaves other keys alone', async () => {
  const store = await openNewStore();
  const storage = fakeStorage({
    first_time: 'true',
    [LIST_KEY]: '["a"]',
    [keyFor('a')]: JSON.stringify(legacyRecording('a')),
  });
  await importLegacyRecordings(store, storage, failOnError);

  expect(await store.getRecording('a')).toEqual({
    id: 'a',
    name: 'Hike a',
    date: START_TIME,
    stats: { distance: 1234.5, elevationGain: 67, elapsedTime: 890 },
    coordinates: [
      {
        latitude: 44.5,
        longitude: -80.35,
        altitude: 300,
        rawAltitude: null,
        accuracy: 5,
        verticalAccuracy: 3,
        timestamp: START_TIME,
        speed: 1,
        heading: null,
      },
    ],
  });
  expect([...storage.data.keys()]).toEqual(['first_time']);
});

test('recovers recordings that were missing from the old list', async () => {
  const store = await openNewStore();
  const storage = fakeStorage({
    [LIST_KEY]: '["c"]',
    [keyFor('a')]: JSON.stringify(legacyRecording('a')),
    [keyFor('b')]: JSON.stringify(legacyRecording('b')),
    [keyFor('c')]: JSON.stringify(legacyRecording('c')),
  });
  await importLegacyRecordings(store, storage, failOnError);
  expect(await store.listRecordings()).toHaveLength(3);
});

test('keeps a recording it cannot read, and still imports the rest', async () => {
  const store = await openNewStore();
  const storage = fakeStorage({
    [LIST_KEY]: '["bad","a"]',
    [keyFor('bad')]: '{"id": "bad", "coord',
    [keyFor('a')]: JSON.stringify(legacyRecording('a')),
  });
  const onError = jest.fn();
  const counts = await importLegacyRecordings(store, storage, onError);

  expect(counts).toEqual({ imported: 1, failed: 1 });
  expect(onError).toHaveBeenCalledTimes(1);
  expect((await store.listRecordings()).map((r) => r.id)).toEqual(['a']);
  expect([...storage.data.keys()]).toEqual([LIST_KEY, keyFor('bad')]);
});

test('does not remove the original when saving it fails', async () => {
  const storage = fakeStorage({ [keyFor('a')]: JSON.stringify(legacyRecording('a')) });
  const store = { importRecording: () => Promise.reject(new Error('disk full')) };
  await importLegacyRecordings(store, storage, () => {});
  expect(storage.data.has(keyFor('a'))).toBe(true);
});
