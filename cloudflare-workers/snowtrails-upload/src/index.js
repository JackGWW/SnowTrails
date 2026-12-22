/**
 * SnowTrails Recording Upload Worker
 * Accepts GPX recordings from the mobile app and stores them in R2.
 *
 * The API key ships inside the app, so anyone can extract it. Assume any request could be hostile:
 * it must not be able to overwrite a recording or fill the bucket.
 */

const MAX_GPX_BYTES = 10 * 1024 * 1024;
// Base64 is a third larger than what it encodes, plus some room for the metadata.
const MAX_BODY_BYTES = Math.ceil((MAX_GPX_BYTES * 4) / 3) + 10 * 1024;

const EARLIEST_START = Date.UTC(2020, 0, 1);
const ONE_DAY_MS = 24 * 60 * 60 * 1000;

const respond = (status, message) => new Response(message, { status });

/** Decodes base64 to bytes, or returns null if it isn't valid base64. */
function decodeBase64(content) {
  try {
    return Uint8Array.from(atob(content), (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

function isGPX(bytes) {
  const start = new TextDecoder().decode(bytes.subarray(0, 1024));
  return start.includes('<?xml') && start.includes('<gpx');
}

/**
 * Builds the storage key. Only the start time comes from the app's filename (for example
 * "2025/01/1737037200000-a1b2c3d4.gpx"). The id is always new, so nothing can be overwritten.
 */
function createKey(filename, now) {
  const match = /^\d{4}\/\d{2}\/(\d{13})-[a-f0-9]{8}\.gpx$/.exec(filename);
  if (!match) return null;

  const claimed = Number(match[1]);
  const isPlausible = claimed >= EARLIEST_START && claimed <= now + ONE_DAY_MS;
  const timestamp = isPlausible ? claimed : now;

  const date = new Date(timestamp);
  const month = String(date.getUTCMonth() + 1).padStart(2, '0');
  const id = crypto.randomUUID().slice(0, 8);
  return `recordings/${date.getUTCFullYear()}/${month}/${timestamp}-${id}.gpx`;
}

const toText = (value) => (typeof value === 'string' ? value.slice(0, 50) : 'unknown');
const toNumber = (value) => (Number.isFinite(value) ? String(value) : '0');

export default {
  async fetch(request, env) {
    if (request.method !== 'POST') return respond(405, 'Method not allowed');

    if (!env.API_KEY || request.headers.get('X-API-Key') !== env.API_KEY) {
      return respond(401, 'Unauthorized');
    }

    // The app has no accounts, so the IP address is the best key there is. People can share one,
    // so the limit is well above what a group of hikers would need.
    const { success } = await env.UPLOAD_LIMITER.limit({
      key: request.headers.get('CF-Connecting-IP') ?? 'unknown',
    });
    if (!success) return respond(429, 'Too many uploads');

    if (Number(request.headers.get('Content-Length')) > MAX_BODY_BYTES) {
      return respond(413, 'Recording too large');
    }

    let body;
    try {
      body = await request.json();
    } catch {
      return respond(400, 'Invalid JSON');
    }

    const { filename, content, metadata } = body ?? {};
    if (typeof filename !== 'string' || typeof content !== 'string' || !metadata) {
      return respond(400, 'Missing required fields: filename, content, metadata');
    }

    const key = createKey(filename, Date.now());
    if (!key) {
      return respond(400, 'Invalid filename format. Expected: YYYY/MM/timestamp-uuid.gpx');
    }

    const gpx = decodeBase64(content);
    if (!gpx) return respond(400, 'Invalid base64 content');
    if (gpx.length > MAX_GPX_BYTES) return respond(413, 'Recording too large');
    if (!isGPX(gpx)) return respond(400, 'Invalid GPX content');

    try {
      await env.SNOWTRAILS_BUCKET.put(key, gpx, {
        httpMetadata: { contentType: 'application/gpx+xml' },
        customMetadata: {
          uploadedAt: new Date().toISOString(),
          appVersion: toText(metadata.app_version),
          platform: toText(metadata.platform),
          distance: toNumber(metadata.distance),
          elevationGain: toNumber(metadata.elevationGain),
          duration: toNumber(metadata.duration),
        },
      });
      return respond(200, 'OK');
    } catch (error) {
      console.error('R2 upload failed:', error);
      return respond(500, 'Upload failed');
    }
  },
};
