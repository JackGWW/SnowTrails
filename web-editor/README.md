# SnowTrails Web Editor

Local web UI for editing the master `data/Trails.gpx` by tracing GPS recordings.

## Setup

```bash
cd web-editor
npm install
npm run dev
```

This starts:

- the Vite dev server on http://localhost:5173 (the UI)
- an Express server on http://localhost:5174 (file IO against `data/`)

Open http://localhost:5173.

## What it edits

- **Reads + writes** `data/Trails.gpx` (the v1 schema with the `st:` namespace)
- **Reads** all `data/recordings/season_*.gpx` for visual context
- **Autosaves** a `data/Trails.draft.gpx` every 30 seconds while there are unsaved changes; restored on next launch if found.

The original file is never overwritten until you click **Save**. Save is atomic (temp file + rename) and verified by readback.

## Tools

- `V` — Select. Click a track or marker to edit; drag vertices on a selected track.
- `T` — Add Track. Click points along recordings, double-click or Enter to finish.
- `M` — Add Marker. Click on map to place. Trail is auto-suggested from nearest track.
- `Cmd/Ctrl+Z` — Undo (per-action, ~50 entries).
- `Cmd/Ctrl+S` — Save.
- `Esc` — Cancel current tool / clear selection.
- `Delete` — Delete selected track or marker.

## Architecture

- `src/state/store.js` — zustand store. Single source of truth. Every mutation pushes a snapshot to the undo stack.
- `src/lib/gpx.js` — parse/serialize the v1 GPX schema. Round-trip safe.
- `src/map/MapView.jsx` — MapLibre + Mapbox GL Draw. Sources: one per recording season, one for master tracks, one for master markers.
- `server/index.js` — minimal Express. Endpoints: `GET/PUT /api/master`, `GET /api/recordings`, `GET/PUT/DELETE /api/draft`, `GET /api/diff`.

## After editing

After you save, run the regular trail-data regeneration to update the mobile app's bundled JSON:

```bash
cd ../data
source venv/bin/activate
python generate_trail_code.py
```
