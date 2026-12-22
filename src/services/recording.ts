/**
 * The app's one recorder and store. App.tsx imports this first, so that when the OS starts the app
 * in the background to deliver locations, the recorder is there to receive them.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Sentry from '@sentry/react-native';
import * as Crypto from 'expo-crypto';
import parkTerrain from '../../data/json/park_terrain.json';
import { importLegacyRecordings } from './legacyRecordings';
import * as tracker from './LocationTracker';
import { Recorder } from './Recorder';
import { RecordingStore } from './RecordingStore';
import { createTerrainLookup } from './TerrainModel';

export function reportRecordingError(error: unknown, operation: string) {
  Sentry.captureException(error, { tags: { service: 'recording', operation } });
}

let storePromise: Promise<RecordingStore> | null = null;

/** Opens the store on first use, and tries again next time if that failed. */
export function getRecordingStore(): Promise<RecordingStore> {
  storePromise ??= RecordingStore.open().catch((error) => {
    storePromise = null;
    throw error;
  });
  return storePromise;
}

export const recorder = new Recorder({
  openStore: getRecordingStore,
  tracker,
  createId: () => Crypto.randomUUID(),
  reportError: reportRecordingError,
  terrainHeightAt: createTerrainLookup(parkTerrain),
});

tracker.subscribeToLocationUpdates(recorder.handleLocations);

/** Settles when recordings from older versions are in the store. Never rejects. */
export const legacyImport: Promise<void> = getRecordingStore()
  .then((store) =>
    importLegacyRecordings(store, AsyncStorage, (error) =>
      reportRecordingError(error, 'legacy-import')
    )
  )
  .catch((error) => reportRecordingError(error, 'legacy-import'));
