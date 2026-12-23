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

type Pack = Awaited<ReturnType<typeof offlineManager.getPacks>>[number];

const isComplete = async (pack: Pack | undefined) =>
  pack !== undefined && (await pack.status()).percentage === 100;

const report = (error: unknown) => reportError(error, { service: 'offline-map', operation: 'save' });

/**
 * Saves the map around the trails on the phone, so that it is there without a signal. Does nothing
 * if that has been done. What is missing after a failure is downloaded the next time.
 */
export async function saveOfflineMap(): Promise<void> {
  const startedAt = performance.now();
  try {
    const packs = await offlineManager.getPacks();
    const current = packs.find(({ name }) => name === OFFLINE_MAP.name);
    if (await isComplete(current)) {
      Storage.setItemSync(SAVED_KEY, OFFLINE_MAP.name);
      // What an older version of the app saved.
      for (const pack of packs) if (pack !== current) await offlineManager.deletePack(pack.name);
      return;
    }

    Storage.removeItemSync(SAVED_KEY);
    // The tiles that it has are not lost: they stay in Mapbox's cache, and are used again.
    if (current) await offlineManager.deletePack(current.name);

    const finish = async (sizeInBytes: number) => {
      // Mapbox can find out during the download that it needs more.
      if (!(await isComplete(await offlineManager.getPack(OFFLINE_MAP.name)))) return;
      Storage.setItemSync(SAVED_KEY, OFFLINE_MAP.name);
      track('offline_map_saved', {
        duration_ms: Math.round(performance.now() - startedAt),
        size_kb: Math.round(sizeInBytes / 1024),
      });
    };

    let isFinished = false;
    await offlineManager.createPack(
      OFFLINE_MAP,
      (_, status) => {
        if (isFinished || status.percentage !== 100) return;
        isFinished = true;
        finish(status.completedResourceSize).catch(report);
      },
      (_, error) => log('warn', 'Offline map not saved', { reason: error.message })
    );
  } catch (error) {
    report(error);
  }
}
