import { create } from 'zustand';
import { parseMaster, parseRecording, serializeMaster, slugify } from '../lib/gpx.js';
import * as api from '../lib/api.js';

// Curated palette — keep these in sync with the colors used by the mobile app's TrailsLayer.
export const PALETTE = [
  '#388E3C', // green
  '#2962FF', // blue
  '#D50000', // red
  '#FF9100', // orange
  '#FFEA00', // yellow
  '#FF00FF', // magenta
  '#212121', // black
  '#989898', // grey
  '#696969', // dark grey
  '#0CE1F1', // light blue
  '#9400D3', // purple
];

export const SYMBOLS = ['Circle', 'Square', 'Diamond'];

const HISTORY_LIMIT = 50;

function snapshot(state) {
  return {
    trails: state.trails.map((t) => ({ ...t, points: t.points.map((p) => [...p]) })),
    markers: state.markers.map((m) => ({ ...m })),
  };
}

export const useStore = create((set, get) => ({
  // Data
  trails: [],
  markers: [],
  recordings: [], // [{id, name, segments: [[[lng,lat], ...], ...]}]

  // UI
  loading: true,
  dirty: false,
  selection: null, // { type: 'trail'|'marker', id }
  tool: 'select', // 'select' | 'add-track' | 'add-marker' | 'extend-track'
  layerVisibility: {
    masterTracks: true,
    masterMarkers: true,
    recordings: {}, // recordingId -> bool
  },
  basemap: 'satellite', // 'satellite' | 'topo'

  // Undo
  history: [], // stack of snapshots (most recent at end)

  // ---- Loading ----
  init: async () => {
    set({ loading: true });
    const [masterXml, recordingsRaw] = await Promise.all([api.fetchMaster(), api.fetchRecordings()]);
    const master = parseMaster(masterXml);
    const recordings = recordingsRaw.map((r) => ({
      id: r.id,
      name: r.name,
      segments: parseRecording(r.xml),
    }));
    const recordingVisibility = Object.fromEntries(recordings.map((r) => [r.id, true]));
    set({
      trails: master.trails,
      markers: master.markers,
      recordings,
      layerVisibility: { masterTracks: true, masterMarkers: true, recordings: recordingVisibility },
      loading: false,
      dirty: false,
      history: [],
    });

    // Offer to restore draft only if it actually differs from master.
    // A draft identical to master (or absent) shouldn't prompt; a declined
    // draft gets cleared so it doesn't nag on every reload.
    try {
      const draft = await api.fetchDraft();
      if (draft && draft !== masterXml) {
        if (confirm('A draft from a previous session was found. Restore it?')) {
          const parsed = parseMaster(draft);
          set({ trails: parsed.trails, markers: parsed.markers, dirty: true });
        } else {
          await api.clearDraft();
        }
      }
    } catch (_) {
      // ignore
    }
  },

  // ---- Mutations (each pushes a history entry) ----
  pushHistory: () => {
    const snap = snapshot(get());
    set((s) => ({
      history: [...s.history, snap].slice(-HISTORY_LIMIT),
      dirty: true,
    }));
  },

  updateTrail: (id, patch) => {
    get().pushHistory();
    set((s) => ({ trails: s.trails.map((t) => (t.id === id ? { ...t, ...patch } : t)) }));
  },

  setTrailGeometry: (id, points) => {
    // Used by Draw on edit-end. Single history entry per discrete edit.
    get().pushHistory();
    set((s) => ({ trails: s.trails.map((t) => (t.id === id ? { ...t, points } : t)) }));
  },

  addTrail: (points, { name = 'New Trail', color = PALETTE[0] } = {}) => {
    get().pushHistory();
    const id = uniqueSlug(get().trails, name);
    const trail = { id, name, color, style: 'solid', showDistance: true, points };
    set((s) => ({ trails: [...s.trails, trail], selection: { type: 'trail', id } }));
    return trail;
  },

  splitTrail: (id, index) => {
    const trail = get().trails.find((t) => t.id === id);
    if (!trail) return;
    if (index <= 0 || index >= trail.points.length - 1) return;
    get().pushHistory();
    // The split vertex is shared so each half is independently editable from that point.
    const firstHalf = trail.points.slice(0, index + 1).map((p) => [...p]);
    const secondHalf = trail.points.slice(index).map((p) => [...p]);
    const newName = `${trail.name} (split)`;
    const newId = uniqueSlug(get().trails, newName);
    const newTrail = { ...trail, id: newId, name: newName, points: secondHalf };
    set((s) => ({
      trails: s.trails.flatMap((t) =>
        t.id === id ? [{ ...t, points: firstHalf }, newTrail] : [t],
      ),
      markers: s.markers.map((m) =>
        m.trailId === id && nearerToSecondHalf(m, firstHalf, secondHalf)
          ? { ...m, trailId: newId }
          : m,
      ),
      selection: { type: 'trail', id },
    }));
  },

  renameTrailId: (oldId, newId) => {
    if (!newId || newId === oldId) return;
    if (get().trails.some((t) => t.id === newId)) return; // collision
    get().pushHistory();
    set((s) => ({
      trails: s.trails.map((t) => (t.id === oldId ? { ...t, id: newId } : t)),
      markers: s.markers.map((m) => (m.trailId === oldId ? { ...m, trailId: newId } : m)),
      selection: s.selection?.id === oldId ? { ...s.selection, id: newId } : s.selection,
    }));
  },

  deleteTrail: (id) => {
    get().pushHistory();
    set((s) => ({
      trails: s.trails.filter((t) => t.id !== id),
      // Orphan its markers (they keep trailId, will be flagged in UI)
      selection: null,
    }));
  },

  updateMarker: (id, patch) => {
    get().pushHistory();
    set((s) => ({ markers: s.markers.map((m) => (m.id === id ? { ...m, ...patch } : m)) }));
  },

  addMarker: ({ lat, lon, symbol = 'Circle', trailId = '' }) => {
    get().pushHistory();
    const marker = { id: cryptoRandomId(), lat, lon, symbol, trailId };
    set((s) => ({ markers: [...s.markers, marker], selection: { type: 'marker', id: marker.id } }));
    return marker;
  },

  deleteMarker: (id) => {
    get().pushHistory();
    set((s) => ({ markers: s.markers.filter((m) => m.id !== id), selection: null }));
  },

  undo: () => {
    const { history } = get();
    if (history.length === 0) return;
    const prev = history[history.length - 1];
    set((s) => ({
      trails: prev.trails,
      markers: prev.markers,
      history: s.history.slice(0, -1),
      dirty: true,
    }));
  },

  // ---- UI state ----
  setSelection: (selection) => set({ selection }),
  setTool: (tool) =>
    // extend-track operates on the currently selected trail, so keep selection.
    set((s) => ({ tool, selection: tool === 'extend-track' ? s.selection : null })),
  setBasemap: (basemap) => set({ basemap }),
  toggleMasterTracks: () =>
    set((s) => ({ layerVisibility: { ...s.layerVisibility, masterTracks: !s.layerVisibility.masterTracks } })),
  toggleMasterMarkers: () =>
    set((s) => ({ layerVisibility: { ...s.layerVisibility, masterMarkers: !s.layerVisibility.masterMarkers } })),
  toggleRecording: (id) =>
    set((s) => ({
      layerVisibility: {
        ...s.layerVisibility,
        recordings: { ...s.layerVisibility.recordings, [id]: !s.layerVisibility.recordings[id] },
      },
    })),
  setAllRecordingsVisible: (visible) =>
    set((s) => ({
      layerVisibility: {
        ...s.layerVisibility,
        recordings: Object.fromEntries(s.recordings.map((r) => [r.id, visible])),
      },
    })),

  // ---- Save ----
  save: async () => {
    const { trails, markers } = get();
    const xml = serializeMaster({ trails, markers });
    const result = await api.saveMaster(xml);
    if (result.ok) {
      await api.clearDraft();
      set({ dirty: false, history: [] });
    }
    return result;
  },

  saveDraft: async () => {
    if (!get().dirty) return;
    const { trails, markers } = get();
    await api.saveDraft(serializeMaster({ trails, markers }));
  },
}));

function uniqueSlug(existing, name) {
  let base = slugify(name);
  let slug = base;
  let n = 1;
  const used = new Set(existing.map((t) => t.id));
  while (used.has(slug)) {
    n += 1;
    slug = `${base}-${n}`;
  }
  return slug;
}

function cryptoRandomId() {
  return crypto.randomUUID().slice(0, 8);
}

function nearerToSecondHalf(marker, first, second) {
  const minSqDist = (pts) => {
    let best = Infinity;
    for (const [lng, lat] of pts) {
      const dx = lng - marker.lon;
      const dy = lat - marker.lat;
      const d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
    return best;
  };
  return minSqDist(second) < minSqDist(first);
}
