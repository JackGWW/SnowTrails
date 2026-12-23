import { Buffer } from 'buffer';
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import Storage from 'expo-sqlite/kv-store';
import { generateGPX } from '../utils/gpxConverter';
import type { FinishedRoute } from './Recorder';
import { reportError, track } from './telemetry';

const ENDPOINT = 'https://snowtrails-upload.snowtrails.workers.dev/upload';
// Ships in the app, so anyone can extract it. The Worker must not treat it as proof of identity.
const API_KEY = 'a8be302ea68ca8bc326b1a4ccf302df4487a07cc06001c3d0cdd3dfcc6ae1469';
const TIMEOUT_MS = 30000;
/** Followed by when the recording started. */
const PENDING_PREFIX = 'pending-upload:';

/** `refused` is for good. After `offline`, there is no point in trying another one now. */
type Outcome = 'uploaded' | 'refused' | 'failed' | 'offline';

/** The server is asking for the same thing later, and not turning it down. */
const isTemporary = (status: number) => status >= 500 || status === 408 || status === 429;

/** YYYY/MM/timestamp-uuid.gpx */
function generateFilename(timestamp: number): string {
  const date = new Date(timestamp);
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  return `${date.getFullYear()}/${month}/${timestamp}-${Crypto.randomUUID().slice(0, 8)}.gpx`;
}

/**
 * Uploads a route in the background, to improve the accuracy of the trail map. It is kept on the
 * phone until that has worked, because there is often no signal on the trails. Never rejects, and
 * failures are not shown to the user. Uploads are anonymous, so don't send anything here that
 * identifies the user, or report anything that identifies the stored file.
 */
export async function uploadRecording(route: FinishedRoute): Promise<void> {
  try {
    await Storage.setItemAsync(PENDING_PREFIX + route.startedAt, JSON.stringify(route));
  } catch (error) {
    report(error, 'keep');
    await upload(route, false);
    return;
  }
  await uploadPending();
}

let lastRun: Promise<void> = Promise.resolve();

/** Tries every route that hasn't been uploaded yet. One run at a time, so that none goes twice. */
export function uploadPending(): Promise<void> {
  lastRun = lastRun.then(uploadAll).catch((error) => report(error, 'read-pending'));
  return lastRun;
}

async function uploadAll(): Promise<void> {
  const keys = await Storage.getAllKeysAsync();
  for (const key of keys.filter((name) => name.startsWith(PENDING_PREFIX))) {
    const route = await Storage.getItemAsync(key);
    if (route === null) continue;
    const outcome = await upload(JSON.parse(route) as FinishedRoute, true);
    if (outcome === 'offline') return;
    if (outcome !== 'failed') await Storage.removeItemAsync(key);
  }
}

const report = (error: unknown, operation: string) =>
  reportError(error, { service: 'RecordingUpload', operation });

async function upload(
  { coordinates, startedAt, stats }: FinishedRoute,
  isKept: boolean
): Promise<Outcome> {
  const gpx = generateGPX(coordinates, { ...stats, timestamp: startedAt });
  const body = JSON.stringify({
    filename: generateFilename(startedAt),
    content: Buffer.from(gpx, 'utf-8').toString('base64'),
    metadata: {
      distance: stats.distance,
      elevationGain: stats.elevationGain,
      duration: stats.elapsedTime,
      app_version: Application.nativeApplicationVersion ?? 'unknown',
      platform: Device.osName ?? 'unknown',
    },
  });
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const uploadStart = performance.now();
  const getDuration = () => Math.round(performance.now() - uploadStart);
  let status: number | null = null;

  try {
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': API_KEY,
      },
      body,
      signal: controller.signal,
    });

    status = response.status;
    if (!response.ok) {
      throw new Error(`Upload failed: ${response.status} ${await response.text()}`);
    }
    track('recording_uploaded', { duration_ms: getDuration(), size_kb: Math.round(gpx.length / 1024) });
    return 'uploaded';
  } catch (error) {
    const isTimeout = controller.signal.aborted;
    const isRefused = status !== null && !isTemporary(status);
    track('recording_upload_failed', {
      duration_ms: getDuration(),
      status,
      is_timeout: isTimeout,
      will_retry: isKept && !isRefused,
    });
    // Having no signal is normal here, and not an error.
    if (status !== null) report(error, 'upload');
    if (isRefused) return 'refused';
    return status === null && !isTimeout ? 'offline' : 'failed';
  } finally {
    clearTimeout(timeoutId);
  }
}
