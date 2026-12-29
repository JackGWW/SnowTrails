/**
 * The app's one recorder and store. App.tsx imports this first, so that when the OS starts the app
 * in the background to deliver locations, the recorder is there to receive them.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Battery from 'expo-battery';
import * as Crypto from 'expo-crypto';
import { AppState, Platform } from 'react-native';
import parkTerrain from '../../data/json/park_terrain.json';
import { getDistanceToTrail } from '../utils/trails';
import { importLegacyRecordings } from './legacyRecordings';
import * as reminders from './hikeReminders';
import * as tracker from './LocationTracker';
import { Recorder } from './Recorder';
import { keepCardUpdated } from './RecordingCard';
import { RecordingStore } from './RecordingStore';
import { systemCard } from './systemCard';
import { reportError, track } from './telemetry';
import { createTerrainLookup } from './TerrainModel';

export function reportRecordingError(error: unknown, operation: string) {
  reportError(error, { service: 'recording', operation });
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
  tracker: {
    ...tracker,
    async startTracking() {
      const isStarted = await tracker.startTracking();
      // On Android, this has put back the notification without figures.
      card.refresh();
      return isStarted;
    },
  },
  createId: () => Crypto.randomUUID(),
  reportError: reportRecordingError,
  track,
  // Simulators, which have no battery, say -1.
  getBatteryLevel: async () => {
    const level = await Battery.getBatteryLevelAsync();
    return level < 0 ? null : level;
  },
  terrainHeightAt: createTerrainLookup(parkTerrain),
  distanceToTrail: getDistanceToTrail,
  reminders,
});

tracker.subscribeToLocationUpdates(recorder.handleLocations);
const card = keepCardUpdated({
  recorder,
  system: systemCard,
  reportError: reportRecordingError,
});
void reminders.haveBecomeAllowed();
AppState.addEventListener('change', async (state) => {
  if (state !== 'active') return;
  if (Platform.OS === 'android' && (await reminders.haveBecomeAllowed())) {
    await recorder.repostNotification();
  }
  // iOS may not have let the app start the card before.
  card.refresh();
});

/** Settles when recordings from older versions are in the store. Never rejects. */
export const legacyImport: Promise<void> = getRecordingStore()
  .then(async (store) => {
    const { imported, failed } = await importLegacyRecordings(store, AsyncStorage, (error) =>
      reportRecordingError(error, 'legacy-import')
    );
    if (imported + failed > 0) {
      track('legacy_recordings_imported', { imported_count: imported, failed_count: failed });
    }
  })
  .catch((error) => reportRecordingError(error, 'legacy-import'));
