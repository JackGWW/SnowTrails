import type AsyncStorage from '@react-native-async-storage/async-storage';
import type { Coordinate, Recording } from '../types';
import type { RecordingStore } from './RecordingStore';

const LIST_KEY = '@snowtrails/recordings_list';
const RECORDING_PREFIX = '@snowtrails/recording_';

type LegacyStorage = Pick<typeof AsyncStorage, 'getAllKeys' | 'getItem' | 'removeItem'>;

type Json = Record<string, unknown>;
const isObject = (value: unknown): value is Json => typeof value === 'object' && value !== null;
const numberOrNull = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

function parseCoordinate(value: unknown, fallbackTimestamp: number): Coordinate | null {
  if (!isObject(value)) return null;
  const latitude = numberOrNull(value.latitude);
  const longitude = numberOrNull(value.longitude);
  if (latitude === null || longitude === null) return null;
  return {
    latitude,
    longitude,
    altitude: numberOrNull(value.altitude),
    rawAltitude: null,
    accuracy: numberOrNull(value.accuracy),
    verticalAccuracy: numberOrNull(value.verticalAccuracy),
    speed: numberOrNull(value.speed),
    heading: numberOrNull(value.heading),
    timestamp: numberOrNull(value.timestamp) ?? fallbackTimestamp,
  };
}

function parseRecording(json: string): Recording {
  const value: unknown = JSON.parse(json);
  if (!isObject(value) || typeof value.id !== 'string' || typeof value.date !== 'number') {
    throw new Error('Unrecognised recording format');
  }
  const { id, date } = value;
  const stats = isObject(value.stats) ? value.stats : {};
  const coordinates = Array.isArray(value.coordinates) ? value.coordinates : [];
  return {
    id,
    date,
    name: typeof value.name === 'string' ? value.name : 'Snowshoe',
    stats: {
      distance: numberOrNull(stats.distance) ?? 0,
      elevationGain: numberOrNull(stats.elevationGain) ?? 0,
      elapsedTime: numberOrNull(stats.elapsedTime) ?? 0,
    },
    coordinates: coordinates
      .map((c) => parseCoordinate(c, date))
      .filter((c): c is Coordinate => c !== null),
  };
}

/**
 * Moves recordings saved by version 2.3.0 and earlier out of AsyncStorage.
 *
 * It looks for the recordings themselves instead of trusting the old list of ids, because a bug
 * could empty that list while leaving the recordings behind. Each one is removed only after it is
 * safely in the new store, so this can be interrupted and run again.
 */
export async function importLegacyRecordings(
  store: Pick<RecordingStore, 'importRecording'>,
  storage: LegacyStorage,
  onError: (error: unknown) => void
): Promise<{ imported: number; failed: number }> {
  const keys = (await storage.getAllKeys()).filter((key) => key.startsWith(RECORDING_PREFIX));
  let failed = 0;

  // One at a time: a long recording can be half a megabyte of JSON.
  for (const key of keys) {
    try {
      const json = await storage.getItem(key);
      if (json) await store.importRecording(parseRecording(json));
      await storage.removeItem(key);
    } catch (error) {
      failed += 1;
      onError(error);
    }
  }

  if (failed === 0) await storage.removeItem(LIST_KEY);
  return { imported: keys.length - failed, failed };
}
