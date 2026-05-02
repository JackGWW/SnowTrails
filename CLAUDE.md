## Commands

- `yarn start` — Expo dev server (Yarn 4 via corepack).
- `yarn ios` / `yarn android` — local native build + run.
- `yarn install` — sync dependencies after `package.json` changes.
- `npx expo-doctor` — verify native modules before pushing.
- `eas build --profile {development|preview|production} --platform {ios|android|all}` — signed builds (requires Expo login).
- Trail data regeneration (Python venv required): `cd data && source venv/bin/activate && python generate_trail_code.py`.

## Architecture

### Two screens, one Mapbox style
- **`LiveMap.js`** — GPS tracking, recording, history. The "doing" screen.
- **`StaticMap.js`** — pan/zoom trail map. The "browsing" screen.

Visual layers live in `src/components/map/` and are barrel-exported via `map/index.js` (`TrailsLayer`, `RecordedRouteLayers` → `OverlayRouteLayer`/`CurrentRouteLayer`/`HistoryDetailRouteLayer`, `RecordingStatsBar`, `RecordingControls`, `MapControlButtons`, `OverlayPill`, `Legend`, `StatsSummary`, `toastConfig`). When adding map UI, prefer composing another small component in this folder over expanding `LiveMap.js`.

### GPS pipeline: Tracker → Filter → Recording
Location flows in one direction:
1. `services/LocationTracker.js` — wraps `expo-location` foreground tracking. 
2. `services/GPSFilter.js` — rejects samples with poor accuracy, implausible speed, or stale timestamps; smooths switchbacks. 
3. `useRecording` — consumes filtered samples, persists per-recording state.

When changing GPS behavior, change the filter or accumulator config rather than adding ad-hoc checks at the call site.

### Recording persistence + upload
- `services/RecordingStorageService.js` — local persistence via AsyncStorage. 
- `services/RecordingUploadService.js` — POSTs base64-encoded GPX to a Cloudflare Worker. Endpoint + API key come from `EXPO_PUBLIC_CLOUDFLARE_UPLOAD_ENDPOINT` / `EXPO_PUBLIC_CLOUDFLARE_UPLOAD_API_KEY` 
- `cloudflare-workers/snowtrails-upload/` — the receiving Worker; writes to R2 bucket `snowtrails` under `recordings/YYYY/MM/timestamp-uuid.gpx`. Deploy with `wrangler deploy` from that subdirectory. Its README has the full API contract.
- `utils/gpxConverter.js` — coordinates → GPX serialization used before upload.

### Trail data is build-time, not runtime
`data/json/all_trails.json` and `data/json/all_markers.json` are generated artifacts. Source GPX lives in `data/rawGpx/` and `data/Trails.gpx`; `data/generate_trail_code.py` regenerates the JSON (and the elevation/distance caches `elevation_cache.json`, `trail_distance_cache.json`). Do **not** hand-edit the JSON files — change the source GPX or the generator and re-run.

### Analytics & crash reporting
Sentry (`@sentry/react-native`) and Amplitude are initialized at the top of `App.js`; the app is wrapped with `Sentry.wrap(App)`. Both DSN/key are checked-in client identifiers, not secrets.

## Conventions

- Function components + hooks; `App.js` is the only class component left and exists for the intro-slider lifecycle.
- Map constants (zoom, bounds, colors) belong in `utils/mapConfig.js` or `utils/constants.js`, not inline literals.