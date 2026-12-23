import { Buffer } from 'buffer';
import * as Application from 'expo-application';
import * as Crypto from 'expo-crypto';
import * as Device from 'expo-device';
import { generateGPX } from '../utils/gpxConverter';
import type { FinishedRoute } from './Recorder';
import { reportError, track } from './telemetry';

const ENDPOINT = 'https://snowtrails-upload.snowtrails.workers.dev/upload';
// Ships in the app, so anyone can extract it. The Worker must not treat it as proof of identity.
const API_KEY = 'a8be302ea68ca8bc326b1a4ccf302df4487a07cc06001c3d0cdd3dfcc6ae1469';
const TIMEOUT_MS = 30000;

/** YYYY/MM/timestamp-uuid.gpx */
function generateFilename(timestamp: number): string {
  const date = new Date(timestamp);
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  return `${date.getFullYear()}/${month}/${timestamp}-${Crypto.randomUUID().slice(0, 8)}.gpx`;
}

/**
 * Uploads a route in the background, to improve the accuracy of the trail map. Failures are reported
 * and not shown to the user. Uploads are anonymous, so don't send anything here that identifies the
 * user, or report anything that identifies the stored file.
 */
export async function uploadRecording({
  coordinates,
  startedAt,
  stats,
}: FinishedRoute): Promise<void> {
  const filename = generateFilename(startedAt);
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);
  const uploadStart = performance.now();
  const getDuration = () => Math.round(performance.now() - uploadStart);
  let status: number | null = null;

  try {
    const gpx = generateGPX(coordinates, { ...stats, timestamp: startedAt });
    const response = await fetch(ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': API_KEY,
      },
      body: JSON.stringify({
        filename,
        content: Buffer.from(gpx, 'utf-8').toString('base64'),
        metadata: {
          distance: stats.distance,
          elevationGain: stats.elevationGain,
          duration: stats.elapsedTime,
          app_version: Application.nativeApplicationVersion ?? 'unknown',
          platform: Device.osName ?? 'unknown',
        },
      }),
      signal: controller.signal,
    });

    status = response.status;
    if (!response.ok) {
      throw new Error(`Upload failed: ${response.status} ${await response.text()}`);
    }
    track('recording_uploaded', { duration_ms: getDuration(), size_kb: Math.round(gpx.length / 1024) });
  } catch (error) {
    track('recording_upload_failed', {
      duration_ms: getDuration(),
      status,
      is_timeout: controller.signal.aborted,
    });
    reportError(error, { service: 'RecordingUpload', operation: 'upload' });
  } finally {
    clearTimeout(timeoutId);
  }
}
