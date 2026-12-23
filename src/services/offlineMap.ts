import Mapbox from '@rnmapbox/maps';
import Storage from 'expo-sqlite/kv-store';
import { OFFLINE_MAP } from '../utils/mapConfig';
import { log, reportError, track } from './telemetry';

const { offlineManager } = Mapbox;

const SAVED_KEY = 'saved-map';

/** Whether the whole map is on the phone. Known at once, because the first map that is shown needs it. */
export function isMapSaved(): boolean {
  try {
    return Storage.getItemSync(SAVED_KEY) === OFFLINE_MAP.name;
  } catch {
    return false;
  }
}

/**
 * Saves the map around the trails on the phone, so that it is there without a signal. Does nothing
 * if that has been done. What is missing after a failure is downloaded the next time.
 */
export async function saveOfflineMap(): Promise<void> {
  const startedAt = performance.now();
  try {
    for (const pack of await offlineManager.getPacks()) {
      const isCurrent = pack.name === OFFLINE_MAP.name;
      if (isCurrent && (await pack.status()).percentage === 100) {
        Storage.setItemSync(SAVED_KEY, OFFLINE_MAP.name);
        return;
      }
      // Unfinished, or saved by an older version of the app. The tiles it has are not lost: they
      // stay in Mapbox's cache, and are used again below.
      await offlineManager.deletePack(pack.name);
    }

    Storage.removeItemSync(SAVED_KEY);

    let isFinished = false;
    await offlineManager.createPack(
      OFFLINE_MAP,
      (pack, status) => {
        if (isFinished || status.percentage !== 100) return;
        isFinished = true;
        Storage.setItemSync(SAVED_KEY, OFFLINE_MAP.name);
        track('offline_map_saved', {
          duration_ms: Math.round(performance.now() - startedAt),
          size_kb: Math.round(status.completedResourceSize / 1024),
        });
      },
      (pack, error) => log('warn', 'Offline map not saved', { reason: error.message })
    );
  } catch (error) {
    reportError(error, { service: 'offline-map', operation: 'save' });
  }
}
