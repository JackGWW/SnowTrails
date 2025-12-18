import * as Crypto from 'expo-crypto';
import * as Sentry from '@sentry/react-native';
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import { Buffer } from 'buffer';
import { generateGPX } from '../utils/gpxConverter';

// Upload configuration
const UPLOAD_CONFIG = {
  ENDPOINT: process.env.EXPO_PUBLIC_CLOUDFLARE_UPLOAD_ENDPOINT || '',
  API_KEY: process.env.EXPO_PUBLIC_CLOUDFLARE_UPLOAD_API_KEY || '',
  MIN_DISTANCE_METERS: 100,
  TIMEOUT_MS: 30000,
};

/**
 * Generate unique filename for recording
 * Format: YYYY/MM/timestamp-uuid.gpx
 *
 * @param {number} timestamp - Unix timestamp in milliseconds
 * @returns {string} Filename path
 */
function generateFilename(timestamp) {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = (date.getMonth() + 1).toString().padStart(2, '0');
  const uuid = Crypto.randomUUID().substring(0, 8); // Short UUID

  return `${year}/${month}/${timestamp}-${uuid}.gpx`;
}

/**
 * Upload GPX content to Cloudflare R2 via Worker
 * Note: This is a fire-and-forget operation - errors are logged but not surfaced
 *
 * @param {string} gpxContent - GPX XML content
 * @param {string} filename - Target filename path
 * @param {Object} metadata - Additional metadata
 */
async function uploadToR2(gpxContent, filename, metadata) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), UPLOAD_CONFIG.TIMEOUT_MS);

  try {
    // Base64 encode GPX content for safe JSON transport
    const base64Content = Buffer.from(gpxContent, 'utf-8').toString('base64');

    const response = await fetch(UPLOAD_CONFIG.ENDPOINT, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': UPLOAD_CONFIG.API_KEY,
      },
      body: JSON.stringify({
        filename,
        content: base64Content,
        metadata: {
          ...metadata,
          app_version: Application.nativeApplicationVersion || '2.0.1',
          platform: Device.osName || 'unknown',
        },
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`Upload failed: ${response.status} ${errorText}`);
    }

    console.log(`Recording uploaded successfully: ${filename}`);

    // Log success to analytics
    Sentry.addBreadcrumb({
      category: 'recording',
      message: 'Recording uploaded',
      level: 'info',
      data: { filename, distance: metadata.distance },
    });
  } catch (error) {
    clearTimeout(timeoutId);

    // Log error to Sentry but don't throw (silent failure)
    Sentry.captureException(error, {
      tags: {
        component: 'RecordingUpload',
        filename,
      },
      extra: {
        distance: metadata.distance,
        duration: metadata.duration,
      },
    });

    console.error('Recording upload failed:', error);
  }
}

/**
 * Upload a trail recording to Cloudflare R2
 * This is a fire-and-forget operation that returns immediately
 *
 * @param {Array} coordinates - Array of recorded coordinates
 * @param {Object} metadata - Recording metadata (distance, elevationGain, elapsedTime, timestamp)
 * @returns {Promise} Promise that resolves immediately (do not await)
 */
export function uploadRecording(coordinates, metadata) {
  // Validate distance threshold
  if (metadata.distance < UPLOAD_CONFIG.MIN_DISTANCE_METERS) {
    console.log(
      `Skipping upload: distance ${metadata.distance}m < ${UPLOAD_CONFIG.MIN_DISTANCE_METERS}m`
    );
    return Promise.resolve();
  }

  // Validate coordinates
  if (!coordinates || coordinates.length < 2) {
    console.log('Skipping upload: insufficient coordinates');
    return Promise.resolve();
  }

  // Validate configuration
  if (!UPLOAD_CONFIG.ENDPOINT || !UPLOAD_CONFIG.API_KEY) {
    console.log('Skipping upload: missing configuration (ENDPOINT or API_KEY)');
    return Promise.resolve();
  }

  // Generate GPX content
  const gpxContent = generateGPX(coordinates, metadata);

  // Generate unique filename
  const filename = generateFilename(metadata.timestamp);

  // Fire-and-forget upload
  // Note: Caller should NOT await this promise
  return uploadToR2(gpxContent, filename, {
    distance: metadata.distance,
    elevationGain: metadata.elevationGain,
    duration: metadata.elapsedTime,
  });
}
