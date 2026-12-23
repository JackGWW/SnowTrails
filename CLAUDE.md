## Commands

- `yarn check`: types, lint and tests. Run it before every commit; CI runs the same thing. The tests need Node 22 or later.
- `yarn test src/services/Recorder.test.ts`: one test file.
- `yarn start`: Expo dev server (Yarn 4 via corepack).
- `yarn ios` / `yarn android`: local native build and run.
- `npx expo install <package>`: add a package at the version this Expo SDK supports. Then run `npx expo-doctor`.
- `node --test` in `cloudflare-workers/snowtrails-upload/`: Worker tests.
- `node evals/tracking/run.mjs`: scores distance and climb on real recordings. See `evals/tracking/README.md`.
- `python -m unittest discover data`: data script tests. Set up with `pip install -r data/requirements.txt`.

In a worktree under `.claude/worktrees`, a package missing from `node_modules` is found in the main checkout's instead. Checks can then pass here and fail in CI, so after changing dependencies, also check a clone somewhere else.

## Architecture

TypeScript in strict mode. `App.tsx` shows the intro once, then two tabs:

- **`LiveMap.tsx`**: GPS tracking, recording, history. The "doing" screen.
- **`StaticMap.tsx`**: a pan and zoom image of the paper map. The "browsing" screen.

`LiveMap.tsx` only puts pieces together. Map layers and controls live in `src/components/map/`, recording UI in `src/components/recordings/`, and behaviour in `src/hooks/`. Add to those rather than growing `LiveMap.tsx`.

### Recording

Locations flow one way: `LocationTracker` → `Recorder` → `TrackProcessor` → `RecordingStore`.

- **`services/Recorder.ts`** owns the recording in progress: start, pause, finish, and recovery after a crash. It is a plain class outside React, because the OS can start the app in the background with no UI to deliver locations. `services/recording.ts` creates the one instance, and `App.tsx` imports it at startup. Components read it with `useRecording`.
- **`services/RecordingStore.ts`** keeps recordings in SQLite. Every point is written as it arrives, so a crash loses nothing. Changes to the tables need a migration, because people have recordings on their phones.
- **`services/TrackProcessor.ts`** turns samples into route points, distance and climb. `GPSFilter` rejects bad samples and smooths positions. `ElevationTracker` takes height from bundled LiDAR (`TerrainModel`, `data/json/park_terrain.json`), or from the phone outside the park. Change GPS behaviour here, not where samples are used, and run the eval bench before and after. Keep these files free of React and Expo, because the bench runs them in Node.
- A point's `altitude` is the corrected height above sea level. `rawAltitude` is the phone's reading. Since version 2.3.0 it is measured from the GPS ellipsoid on both platforms, which is about 36 m lower here. Older iPhone recordings are from sea level.
- **`services/legacyRecordings.ts`** moves recordings from the AsyncStorage format used up to version 2.3.0. Keep it while people may still update from those versions.
- Android can't start location tracking from the background. `recorder.reconnect()` resumes it once the UI is showing.

### Upload

`services/RecordingUploadService.ts` sends finished recordings as GPX to the Cloudflare Worker in `cloudflare-workers/snowtrails-upload/`, which stores them in R2. The endpoint and API key are constants in that file. The key ships in the app, so it is public: the Worker has to be safe against someone who has it. Old app versions stay in use, so the Worker must keep accepting their requests. Its README has the API.

### Trail data is made at build time

`data/json/*.json` is generated from `data/Trails.gpx`. Do **not** edit the JSON by hand. Edit the GPX with the tool in `web-editor/`, then run `python data/generate_trail_code.py`. Distances and climbs come from the bundled LiDAR (`data/json/park_terrain.json`), so there is no cache to refresh.

### Releases

Merging to `master` deploys to production through `.github/workflows/eas-deploy.yml`. If native code changed, it builds and submits to TestFlight and Google Play's internal track. Otherwise it sends the JavaScript straight to users as an over-the-air update.

- Each platform deploys on its own, so check both jobs.
- Once a version is live on the App Store, Apple rejects more builds of it. Raise `version` in `app.json` before the next native change.
- iOS builds need a valid provisioning profile. CI can't renew an expired one: run `eas credentials -p ios` and sign in to Apple.

### Telemetry

`services/telemetry.ts` starts PostHog, Sentry and Amplitude, and is the only file that talks to them. `App.tsx` imports it first.

- `describeUser` sets something lasting about the user, who is only known by a random id.
- Name a button for tap tracking with `accessibilityLabel`, or `ph-label` if it has none. Text on buttons isn't captured, because it can be a recording's name.
- `track` sends an event, `reportError` a caught error (to PostHog and Sentry) and `log` a diagnostic message. Add new events to `TelemetryEvents`. Never put coordinates or recording names in any of them.
- `Recorder` reports through its `track` dependency, so that it stays testable without the SDKs.
- Session replay records the whole screen, including the map. Wrap any new text input in `PostHogMaskView`.
- Only Sentry listens for unhandled promise rejections, because Hermes allows one listener. It passes them on to PostHog.
- The PostHog key comes from `EXPO_PUBLIC_POSTHOG_KEY`: `.env` locally (see `.env.example`), and EAS environment variables for builds and updates. Without it PostHog is off. The Sentry and Amplitude keys are in the code. All three are client identifiers, not secrets.
- `HOG_PERSONAL_API_KEY` is a secret. With it, native builds (`plugins/withPostHogUpload.js`) and updates (`eas-deploy.yml`) upload source maps to PostHog. Without it they skip that.
- Uploaded recordings are anonymous: they are collected to improve the accuracy of the trail map. Never send a user or session id with one, or put the stored filename in telemetry. The upload Worker reports to PostHog too, under a random id for each upload.

## Conventions

- Function components and hooks. React Compiler is on, so don't add `useMemo`, `useCallback` or `memo` for speed.
- Colours go in `src/theme.ts` and map settings in `src/utils/mapConfig.ts`, not inline.
- Tests sit next to the code they test. SQLite tests run against a real database (`src/test/sqlite.ts`).
