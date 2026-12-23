# SnowTrails Upload Worker

Cloudflare Worker that accepts GPX trail recordings from the SnowTrails mobile app and uploads them to R2 storage.

## Setup

### Prerequisites
- Cloudflare account
- Wrangler CLI installed: `npm install -g wrangler`

### Steps

1. **Login to Cloudflare**
   ```bash
   wrangler login
   ```

2. **Create R2 Bucket**
   ```bash
   wrangler r2 bucket create snowtrails
   ```

3. **Generate and Set API Key**
   Generate a strong random API key:
   ```bash
   openssl rand -hex 32
   ```

   Set it as a secret:
   ```bash
   wrangler secret put API_KEY
   # Paste your generated API key when prompted
   ```

4. **Set the PostHog key** (optional)

   Use the same project key as the app. Without it, uploads are only logged in Cloudflare.
   ```bash
   wrangler secret put POSTHOG_KEY
   ```

5. **Deploy Worker**
   ```bash
   cd cloudflare-workers/snowtrails-upload
   npm install
   wrangler deploy
   ```

6. **Update the app**

   Put the Worker's URL and the API key in `src/services/RecordingUploadService.ts`. Both ship inside
   the app, so treat the key as public.

## Testing

Run the unit tests with `node --test`.

Test a deployed Worker with curl:

```bash
# Generate test GPX content
echo '<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="SnowTrails">
  <trk>
    <trkseg>
      <trkpt lat="44.519" lon="-80.352">
        <ele>250</ele>
        <time>2025-01-15T12:00:00Z</time>
      </trkpt>
    </trkseg>
  </trk>
</gpx>' | base64

# Test upload
curl -X POST https://snowtrails-upload.YOUR_SUBDOMAIN.workers.dev/upload \
  -H "X-API-Key: your-secret-key" \
  -H "Content-Type: application/json" \
  -d '{
    "filename": "2025/01/1737037200000-a1b2c3d4.gpx",
    "content": "PD94bWwgdmVyc2lvbj0iMS4wIiBlbmNvZGluZz0iVVRGLTgiPz4KPGdweCB2ZXJzaW9uPSIxLjEiIGNyZWF0b3I9IlNub3dUcmFpbHMiPgogIDx0cms+CiAgICA8dHJrc2VnPgogICAgICA8dHJrcHQgbGF0PSI0NC41MTkiIGxvbj0iLTgwLjM1MiI+CiAgICAgICAgPGVsZT4yNTA8L2VsZT4KICAgICAgICA8dGltZT4yMDI1LTAxLTE1VDEyOjAwOjAwWjwvdGltZT4KICAgICAgPC90cmtwdD4KICAgIDwvdHJrc2VnPgogIDwvdHJrPgo8L2dweD4K",
    "metadata": {
      "distance": 150.5,
      "elevationGain": 10.2,
      "duration": 120,
      "app_version": "2.0.1",
      "platform": "ios"
    }
  }'
```

The Worker chooses a new id for each upload, so look for the key it created under
`recordings/2025/01/` in the Cloudflare dashboard.

## API

### POST /upload

Accepts GPX recording data and uploads to R2.

**Headers:**
- `X-API-Key`: API key for authentication
- `Content-Type`: `application/json`

**Request Body:**
```json
{
  "filename": "YYYY/MM/timestamp-uuid.gpx",
  "content": "base64-encoded-gpx-content",
  "metadata": {
    "distance": 1234.5,
    "elevationGain": 45.2,
    "duration": 932,
    "app_version": "2.0.1",
    "platform": "ios"
  }
}
```

Only the timestamp in `filename` is used, as the recording's start time. The Worker replaces the id,
and uses the current time if the timestamp is before 2020 or in the future.

**Responses:**
- `200 OK` - Upload successful
- `400 Bad Request` - Invalid request (bad filename, invalid GPX, etc.)
- `401 Unauthorized` - Invalid or missing API key
- `405 Method Not Allowed` - Only POST is allowed
- `413 Payload Too Large` - The recording is over 10MB
- `429 Too Many Requests` - Over 20 uploads a minute from one IP address
- `500 Internal Server Error` - R2 upload failed

## Security

The API key only keeps out casual traffic, because anyone can extract it from the app. These protect
the bucket from someone who has it:

- The Worker creates every storage key, so an upload can't overwrite another recording
- Uploads are limited to 20 a minute per IP address in each Cloudflare location. The limit is
  approximate, and people on the same network share it
- Recordings are limited to 10MB
- There are no CORS headers, because only the app needs access

## Monitoring

PostHog gets an `upload_handled` event for each upload, with its `status`, `reason` (if it failed),
`duration_ms`, `size_kb`, `app_version` and `platform`. Storage failures also appear in its error
tracking. Nothing says which user an upload came from, because recordings are anonymous.

Requests with a wrong key or over the rate limit are left out, because anyone can send those and they
would run up the bill. They are in Cloudflare's logs.

View worker logs and analytics:
```bash
wrangler tail
```

Or in the Cloudflare dashboard:
https://dash.cloudflare.com/ → Workers & Pages → snowtrails-upload

## R2 Storage

Recordings are stored in the `snowtrails` bucket with this structure:
```
recordings/
├── 2025/
│   ├── 01/
│   │   ├── 1737037200000-a1b2c3d4.gpx
│   │   ├── 1737037500000-e5f6g7h8.gpx
│   │   └── ...
│   ├── 02/
│   └── ...
```

Browse R2 bucket:
```bash
wrangler r2 object list snowtrails --prefix "recordings/2025/"
```

## Cost

Cloudflare R2 pricing:
- Storage: $0.015/GB-month
- Class A operations (writes): $4.50 per million
- Class B operations (reads): $0.36 per million

Expected costs for ~1000 recordings/month (~200MB):
- Storage: ~$0.003/month
- Uploads: ~$0.005/month
- **Total: < $0.01/month**

Cloudflare Workers:
- Free tier: 100,000 requests/day
- Expected usage: Well within free tier
