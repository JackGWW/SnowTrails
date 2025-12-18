/**
 * SnowTrails Recording Upload Worker
 * Accepts GPX recordings from the mobile app and uploads to R2 storage
 */

/**
 * Validate filename format (YYYY/MM/timestamp-uuid.gpx)
 */
function isValidFilename(filename) {
  const pattern = /^\d{4}\/\d{2}\/\d{13}-[a-f0-9]{8}\.gpx$/;
  return pattern.test(filename);
}

/**
 * Validate GPX content (basic check)
 */
function isValidGPX(content) {
  if (typeof content !== 'string') return false;
  if (content.length > 10 * 1024 * 1024) return false; // 10MB max
  if (!content.includes('<?xml')) return false;
  if (!content.includes('<gpx')) return false;
  return true;
}

/**
 * Handle CORS preflight requests
 */
function handleCORS() {
  return new Response(null, {
    status: 204,
    headers: {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-API-Key',
      'Access-Control-Max-Age': '86400',
    },
  });
}

/**
 * Add CORS headers to response
 */
function addCORSHeaders(response) {
  response.headers.set('Access-Control-Allow-Origin', '*');
  return response;
}

export default {
  async fetch(request, env) {
    // Handle CORS preflight
    if (request.method === 'OPTIONS') {
      return handleCORS();
    }

    // Only accept POST
    if (request.method !== 'POST') {
      return addCORSHeaders(new Response('Method not allowed', { status: 405 }));
    }

    // Validate API key
    const apiKey = request.headers.get('X-API-Key');
    if (!apiKey || apiKey !== env.API_KEY) {
      return addCORSHeaders(new Response('Unauthorized', { status: 401 }));
    }

    // Parse request body
    let body;
    try {
      body = await request.json();
    } catch (error) {
      return addCORSHeaders(new Response('Invalid JSON', { status: 400 }));
    }

    const { filename, content, metadata } = body;

    // Validate required fields
    if (!filename || !content || !metadata) {
      return addCORSHeaders(
        new Response('Missing required fields: filename, content, metadata', { status: 400 })
      );
    }

    // Validate filename format
    if (!isValidFilename(filename)) {
      return addCORSHeaders(
        new Response('Invalid filename format. Expected: YYYY/MM/timestamp-uuid.gpx', {
          status: 400,
        })
      );
    }

    // Decode and validate GPX content
    let gpxContent;
    try {
      gpxContent = atob(content); // Base64 decode
    } catch (error) {
      return addCORSHeaders(new Response('Invalid base64 content', { status: 400 }));
    }

    if (!isValidGPX(gpxContent)) {
      return addCORSHeaders(
        new Response('Invalid GPX content (must be valid XML with GPX structure)', {
          status: 400,
        })
      );
    }

    // Upload to R2
    try {
      await env.SNOWTRAILS_BUCKET.put(`recordings/${filename}`, gpxContent, {
        httpMetadata: {
          contentType: 'application/gpx+xml',
        },
        customMetadata: {
          uploadedAt: new Date().toISOString(),
          appVersion: metadata.app_version || 'unknown',
          platform: metadata.platform || 'unknown',
          distance: (metadata.distance || 0).toString(),
          elevationGain: (metadata.elevationGain || 0).toString(),
          duration: (metadata.duration || 0).toString(),
        },
      });

      return addCORSHeaders(new Response('OK', { status: 200 }));
    } catch (error) {
      console.error('R2 upload failed:', error);
      return addCORSHeaders(new Response('Upload failed', { status: 500 }));
    }
  },
};
