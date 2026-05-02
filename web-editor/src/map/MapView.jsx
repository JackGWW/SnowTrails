import { useEffect, useRef, useState } from 'react';
import maplibregl from 'maplibre-gl';
import { useStore } from '../state/store.js';
import { BASEMAPS } from './basemaps.js';

const INITIAL_CENTER = [-80.36, 44.52]; // Blue Mountain, ON — derived from Trails.gpx bounds
const INITIAL_ZOOM = 14;

const RECORDINGS_PAINT = {
  'line-color': '#d0d0d0',
  'line-opacity': 0.5,
  'line-width': 2.5,
};

const MASTER_TRACKS_PAINT = {
  'line-color': ['get', 'color'],
  'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 14, 3, 18, 5],
  'line-opacity': 1,
};

const SELECTION_HALO_PAINT = {
  'line-color': '#fff',
  'line-width': [
    'interpolate', ['linear'], ['zoom'],
    11, ['case', ['boolean', ['feature-state', 'selected'], false], 6, 0],
    14, ['case', ['boolean', ['feature-state', 'selected'], false], 10, 0],
    18, ['case', ['boolean', ['feature-state', 'selected'], false], 15, 0],
  ],
  'line-blur': 4,
  'line-opacity': 0.7,
};

const MARKER_ICON_SIZE = ['interpolate', ['linear'], ['zoom'], 12, 0.3, 16, 1.0, 21, 1.8];

const MASTER_MARKERS_PAINT_CIRCLE = {
  'circle-color': ['get', 'color'],
  'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 2, 16, 8, 21, 15],
  'circle-stroke-color': '#fff',
  'circle-stroke-width': [
    'interpolate', ['linear'], ['zoom'],
    12, ['case', ['boolean', ['feature-state', 'selected'], false], 1.0, 0.5],
    16, ['case', ['boolean', ['feature-state', 'selected'], false], 3, 1.5],
    21, ['case', ['boolean', ['feature-state', 'selected'], false], 6, 3],
  ],
};

// Drag handles for the selected trail's vertices. Hidden at/below zoom 18 so
// they only appear when the user has zoomed in far enough to do meaningful
// per-vertex edits. White-fill + black stroke so they're visually distinct
// from trail markers (color-fill).
const EDIT_VERTEX_PAINT = {
  'circle-color': '#fff',
  'circle-radius': [
    'interpolate', ['linear'], ['zoom'],
    18, 0,
    20, 7,
  ],
  'circle-stroke-color': '#000',
  'circle-stroke-width': [
    'interpolate', ['linear'], ['zoom'],
    18, 0,
    20, 2,
  ],
};

// Smaller "ghost" handles at each segment midpoint — drag to insert a new vertex.
const EDIT_MIDPOINT_PAINT = {
  'circle-color': '#fff',
  'circle-radius': [
    'interpolate', ['linear'], ['zoom'],
    18, 0,
    20, 5,
  ],
  'circle-stroke-color': '#000',
  'circle-stroke-width': [
    'interpolate', ['linear'], ['zoom'],
    18, 0,
    20, 1.5,
  ],
  'circle-opacity': 0.6,
};

const EMPTY_FC = { type: 'FeatureCollection', features: [] };

export default function MapView() {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const [zoom, setZoom] = useState(INITIAL_ZOOM);

  const recordings = useStore((s) => s.recordings);
  const trails = useStore((s) => s.trails);
  const markers = useStore((s) => s.markers);
  const layerVisibility = useStore((s) => s.layerVisibility);
  const basemap = useStore((s) => s.basemap);
  const selection = useStore((s) => s.selection);
  const tool = useStore((s) => s.tool);

  // Initialize map once
  useEffect(() => {
    if (mapRef.current) return;
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: BASEMAPS.satellite,
      center: INITIAL_CENTER,
      zoom: INITIAL_ZOOM,
      bearing: 210,
    });
    map.addControl(new maplibregl.NavigationControl(), 'top-right');
    map.addControl(new maplibregl.ScaleControl(), 'bottom-left');

    map.on('load', () => {
      addAllSources(map);
      wireClickHandlers(map);
    });
    map.on('zoom', () => setZoom(map.getZoom()));

    mapRef.current = map;
    return () => {
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Update master tracks/markers data
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    map.getSource('master-tracks')?.setData(trailsToGeoJson(trails));
    map.getSource('master-markers')?.setData(markersToGeoJson(markers, trails));
  }, [trails, markers]);

  // Update recordings data (one-time after recordings load)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const apply = () => addRecordingLayers(map, recordings);
    if (map.isStyleLoaded()) apply();
    else map.once('load', apply);
  }, [recordings]);

  // Visibility toggles
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    setVisibility(map, 'master-tracks', layerVisibility.masterTracks);
    setVisibility(map, 'master-markers', layerVisibility.masterMarkers);
    for (const r of recordings) {
      setVisibility(map, `recording-${r.id}`, layerVisibility.recordings[r.id] ?? true);
    }
  }, [layerVisibility, recordings]);

  // Selection feature-state
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    map.removeFeatureState({ source: 'master-tracks' });
    map.removeFeatureState({ source: 'master-markers' });
    if (selection?.type === 'trail') {
      map.setFeatureState({ source: 'master-tracks', id: selection.id }, { selected: true });
    }
    if (selection?.type === 'marker') {
      map.setFeatureState({ source: 'master-markers', id: selection.id }, { selected: true });
    }
  }, [selection]);

  // Edit handles for the selected trail (vertices + midpoints)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    refreshEditHandles(map, selection, trails);
  }, [selection, trails]);

  // Basemap swap
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.setStyle(BASEMAPS[basemap]);
    map.once('styledata', () => {
      addAllSources(map);
      wireClickHandlers(map);
      // re-seed data
      const state = useStore.getState();
      map.getSource('master-tracks')?.setData(trailsToGeoJson(state.trails));
      map.getSource('master-markers')?.setData(markersToGeoJson(state.markers, state.trails));
      addRecordingLayers(map, state.recordings);
      refreshEditHandles(map, state.selection, state.trails);
    });
  }, [basemap]);

  // Tool: add-track / add-marker / extend-track
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.getCanvas().style.cursor = tool === 'select' ? '' : 'crosshair';

    if (tool === 'extend-track') {
      const state0 = useStore.getState();
      const trailId = state0.selection?.type === 'trail' ? state0.selection.id : null;
      const baseTrail = trailId ? state0.trails.find((t) => t.id === trailId) : null;
      if (!baseTrail) {
        useStore.getState().setTool('select');
        return;
      }

      let prepend = null; // null until first click determines direction
      const points = baseTrail.points.map((p) => [...p]);
      const baseLen = points.length;

      const livePreview = () => {
        const all = useStore.getState().trails.map((t) =>
          t.id === trailId ? { ...t, points } : t,
        );
        map.getSource('master-tracks')?.setData(trailsToGeoJson(all));
      };

      const onClick = (e) => {
        const c = [e.lngLat.lng, e.lngLat.lat];
        if (prepend === null) {
          const start = baseTrail.points[0];
          const end = baseTrail.points[baseTrail.points.length - 1];
          const dStart = (start[0] - c[0]) ** 2 + (start[1] - c[1]) ** 2;
          const dEnd = (end[0] - c[0]) ** 2 + (end[1] - c[1]) ** 2;
          prepend = dStart < dEnd;
        }
        if (prepend) points.unshift(c);
        else points.push(c);
        livePreview();
      };
      const finish = () => {
        if (points.length > baseLen) {
          useStore.getState().setTrailGeometry(trailId, points);
        }
        useStore.getState().setTool('select');
      };
      const onDblClick = () => finish();
      const onKey = (e) => { if (e.key === 'Enter') finish(); };

      map.on('click', onClick);
      map.on('dblclick', onDblClick);
      map.doubleClickZoom.disable();
      window.addEventListener('keydown', onKey);
      return () => {
        map.off('click', onClick);
        map.off('dblclick', onDblClick);
        map.doubleClickZoom.enable();
        window.removeEventListener('keydown', onKey);
        // Reset master-tracks from the store. On commit this matches the new
        // trail; on cancel (Esc → setTool('select')) it discards the preview.
        map.getSource('master-tracks')?.setData(trailsToGeoJson(useStore.getState().trails));
      };
    }

    if (tool === 'add-marker') {
      const onClick = (e) => {
        const { lng, lat } = e.lngLat;
        const trailId = nearestTrailId(useStore.getState().trails, lng, lat) || '';
        useStore.getState().addMarker({ lat, lon: lng, symbol: 'Circle', trailId });
        useStore.getState().setTool('select');
      };
      map.once('click', onClick);
      return () => map.off('click', onClick);
    }

    if (tool === 'add-track') {
      const points = [];
      const onClick = (e) => {
        points.push([e.lngLat.lng, e.lngLat.lat]);
        // Live preview source
        const data = { type: 'Feature', geometry: { type: 'LineString', coordinates: points }, properties: {} };
        const src = map.getSource('add-track-preview');
        if (src) src.setData(data);
        else {
          map.addSource('add-track-preview', { type: 'geojson', data });
          map.addLayer({
            id: 'add-track-preview',
            type: 'line',
            source: 'add-track-preview',
            paint: { 'line-color': '#ffeb3b', 'line-width': 4, 'line-dasharray': [2, 2] },
          });
        }
      };
      const onDblClick = () => finish();
      const onKey = (e) => { if (e.key === 'Enter') finish(); };
      const finish = () => {
        if (points.length >= 2) {
          useStore.getState().addTrail(points);
        }
        if (map.getLayer('add-track-preview')) map.removeLayer('add-track-preview');
        if (map.getSource('add-track-preview')) map.removeSource('add-track-preview');
        useStore.getState().setTool('select');
      };
      map.on('click', onClick);
      map.on('dblclick', onDblClick);
      map.doubleClickZoom.disable();
      window.addEventListener('keydown', onKey);
      return () => {
        map.off('click', onClick);
        map.off('dblclick', onDblClick);
        map.doubleClickZoom.enable();
        window.removeEventListener('keydown', onKey);
        if (map.getLayer('add-track-preview')) map.removeLayer('add-track-preview');
        if (map.getSource('add-track-preview')) map.removeSource('add-track-preview');
      };
    }
  }, [tool]);

  // Vertex editing for the selected trail.
  // - Drag a vertex handle to move it.
  // - Drag a midpoint handle to insert a new vertex at that segment.
  // - Right-click a vertex to delete it (min 2 vertices remain).
  // - Shift+right-click an interior vertex to split the trail into two at that point.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (selection?.type !== 'trail') return;

    const canvas = map.getCanvas();
    const getTrail = () => useStore.getState().trails.find((t) => t.id === selection.id);
    let drag = null; // { index, points }

    // During drag, render the in-flight geometry to the map sources without
    // committing to the store. The store gets one entry on mouseup so undo
    // treats the drag as a single action.
    const livePreview = (points) => {
      const all = useStore.getState().trails.map((t) =>
        t.id === selection.id ? { ...t, points } : t,
      );
      map.getSource('master-tracks')?.setData(trailsToGeoJson(all));
      const trail = all.find((t) => t.id === selection.id);
      if (trail) {
        map.getSource('edit-vertices')?.setData(editVerticesToGeoJson(trail));
        map.getSource('edit-midpoints')?.setData(editMidpointsToGeoJson(trail));
      }
    };

    const onMouseDown = (e) => {
      if (e.originalEvent.button !== 0) return;
      if (useStore.getState().tool !== 'select') return;
      const trail = getTrail();
      if (!trail) return;

      // Cancel MapLibre's default drag-pan for this gesture. MapLibre checks
      // defaultPrevented on its own MapMouseEvent before starting a pan.
      e.preventDefault();

      const feat = e.features[0];
      const idx = feat.properties.index;
      const points = trail.points.map((p) => [...p]);
      let dragIndex;
      if (feat.layer.id === 'edit-midpoints') {
        points.splice(idx + 1, 0, [e.lngLat.lng, e.lngLat.lat]);
        dragIndex = idx + 1;
      } else {
        points[idx] = [e.lngLat.lng, e.lngLat.lat];
        dragIndex = idx;
      }
      drag = { index: dragIndex, points };
      canvas.style.cursor = 'grabbing';
      livePreview(points);
    };

    const onMouseMove = (e) => {
      if (!drag) return;
      drag.points[drag.index] = [e.lngLat.lng, e.lngLat.lat];
      livePreview(drag.points);
    };

    const onMouseUp = () => {
      if (!drag) return;
      const trail = getTrail();
      const changed = !trail || !pointsEqual(trail.points, drag.points);
      if (changed) useStore.getState().setTrailGeometry(selection.id, drag.points);
      drag = null;
      canvas.style.cursor = '';
    };

    const onContextMenu = (e) => {
      if (useStore.getState().tool !== 'select') return;
      const features = map.queryRenderedFeatures(e.point, { layers: ['edit-vertices'] });
      if (features.length === 0) return;
      e.preventDefault();
      const trail = getTrail();
      if (!trail) return;
      const index = features[0].properties.index;
      if (e.originalEvent.shiftKey) {
        // Split at an interior vertex; endpoints would yield a 1-point trail.
        if (index <= 0 || index >= trail.points.length - 1) return;
        useStore.getState().splitTrail(selection.id, index);
      } else {
        if (trail.points.length <= 2) return;
        useStore.getState().setTrailGeometry(selection.id, trail.points.filter((_, i) => i !== index));
      }
    };

    const onEnterHandle = () => {
      if (!drag && useStore.getState().tool === 'select') canvas.style.cursor = 'grab';
    };
    const onLeaveHandle = () => {
      if (!drag && useStore.getState().tool === 'select') canvas.style.cursor = '';
    };

    map.on('mousedown', 'edit-vertices', onMouseDown);
    map.on('mousedown', 'edit-midpoints', onMouseDown);
    map.on('mousemove', onMouseMove);
    map.on('mouseup', onMouseUp);
    map.on('contextmenu', onContextMenu);
    map.on('mouseenter', 'edit-vertices', onEnterHandle);
    map.on('mouseleave', 'edit-vertices', onLeaveHandle);
    map.on('mouseenter', 'edit-midpoints', onEnterHandle);
    map.on('mouseleave', 'edit-midpoints', onLeaveHandle);

    return () => {
      map.off('mousedown', 'edit-vertices', onMouseDown);
      map.off('mousedown', 'edit-midpoints', onMouseDown);
      map.off('mousemove', onMouseMove);
      map.off('mouseup', onMouseUp);
      map.off('contextmenu', onContextMenu);
      map.off('mouseenter', 'edit-vertices', onEnterHandle);
      map.off('mouseleave', 'edit-vertices', onLeaveHandle);
      map.off('mouseenter', 'edit-midpoints', onEnterHandle);
      map.off('mouseleave', 'edit-midpoints', onLeaveHandle);
    };
  }, [selection]);

  return (
    <div className="map-wrapper">
      <div ref={containerRef} className="map" />
      <div className="zoom-indicator">z {zoom.toFixed(2)}</div>
    </div>
  );
}

// ---- helpers ----

function refreshEditHandles(map, selection, trails) {
  const trail = selection?.type === 'trail' ? trails.find((t) => t.id === selection.id) : null;
  map.getSource('edit-vertices')?.setData(trail ? editVerticesToGeoJson(trail) : EMPTY_FC);
  map.getSource('edit-midpoints')?.setData(trail ? editMidpointsToGeoJson(trail) : EMPTY_FC);
}

function addRecordingLayers(map, recordings) {
  // Insert recordings under the *lowest* master layer so every master layer renders on top.
  // master-tracks-solid is added first by addAllSources, so it's the lowest. Fall back through
  // the other names in case ordering changes.
  const beforeId = ['master-tracks-halo', 'master-tracks-solid', 'master-tracks-dotted', 'master-tracks'].find((id) =>
    map.getLayer(id)
  );
  for (const r of recordings) {
    const id = `recording-${r.id}`;
    if (!map.getSource(id)) {
      map.addSource(id, { type: 'geojson', data: recordingToGeoJson(r) });
      map.addLayer(
        {
          id,
          type: 'line',
          source: id,
          paint: RECORDINGS_PAINT,
          layout: { 'line-cap': 'round', 'line-join': 'round' },
        },
        beforeId
      );
    }
  }
}

function addAllSources(map) {
  // Seed sources with whatever's currently in the store so we don't lose data due
  // to a race between map 'load' and the trails/markers effect.
  const { trails, markers } = useStore.getState();

  if (!map.getSource('master-tracks')) {
    map.addSource('master-tracks', {
      type: 'geojson',
      data: trailsToGeoJson(trails),
      promoteId: 'id',
    });
    map.addLayer({
      id: 'master-tracks-halo',
      type: 'line',
      source: 'master-tracks',
      paint: SELECTION_HALO_PAINT,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
    });
    // Dotted-line styling can't be data-driven via a `case` expression on
    // line-dasharray — split into two layers and filter by style.
    map.addLayer({
      id: 'master-tracks-solid',
      type: 'line',
      source: 'master-tracks',
      filter: ['!=', ['get', 'style'], 'dotted'],
      paint: MASTER_TRACKS_PAINT,
      layout: { 'line-cap': 'round', 'line-join': 'round' },
    });
    map.addLayer({
      id: 'master-tracks-dotted',
      type: 'line',
      source: 'master-tracks',
      filter: ['==', ['get', 'style'], 'dotted'],
      paint: { ...MASTER_TRACKS_PAINT, 'line-dasharray': [2, 2] },
      layout: { 'line-cap': 'butt', 'line-join': 'round' },
    });
    // Invisible wide hit-test layer so thin lines are still easy to click.
    map.addLayer({
      id: 'master-tracks',
      type: 'line',
      source: 'master-tracks',
      paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 16 },
    });
  }
  if (!map.getSource('master-markers')) {
    map.addSource('master-markers', {
      type: 'geojson',
      data: markersToGeoJson(markers, trails),
      promoteId: 'id',
    });
    // Three layers, one per shape
    map.addLayer({
      id: 'master-markers-circle',
      type: 'circle',
      source: 'master-markers',
      filter: ['==', ['get', 'symbol'], 'Circle'],
      paint: MASTER_MARKERS_PAINT_CIRCLE,
    });
    addMarkerImages(map);
    map.addLayer({
      id: 'master-markers-square-bg',
      type: 'symbol',
      source: 'master-markers',
      filter: ['==', ['get', 'symbol'], 'Square'],
      layout: { 'icon-image': 'marker-square-bg', 'icon-allow-overlap': true, 'icon-size': MARKER_ICON_SIZE },
    });
    map.addLayer({
      id: 'master-markers-square',
      type: 'symbol',
      source: 'master-markers',
      filter: ['==', ['get', 'symbol'], 'Square'],
      layout: { 'icon-image': 'marker-square', 'icon-allow-overlap': true, 'icon-size': MARKER_ICON_SIZE },
      paint: { 'icon-color': ['get', 'color'] },
    });
    map.addLayer({
      id: 'master-markers-diamond-bg',
      type: 'symbol',
      source: 'master-markers',
      filter: ['==', ['get', 'symbol'], 'Diamond'],
      layout: { 'icon-image': 'marker-diamond-bg', 'icon-allow-overlap': true, 'icon-size': MARKER_ICON_SIZE },
    });
    map.addLayer({
      id: 'master-markers-diamond',
      type: 'symbol',
      source: 'master-markers',
      filter: ['==', ['get', 'symbol'], 'Diamond'],
      layout: { 'icon-image': 'marker-diamond', 'icon-allow-overlap': true, 'icon-size': MARKER_ICON_SIZE },
      paint: { 'icon-color': ['get', 'color'] },
    });
    // Single hit-test layer (transparent) for marker clicks
    map.addLayer({
      id: 'master-markers',
      type: 'circle',
      source: 'master-markers',
      paint: { 'circle-radius': 12, 'circle-color': '#000', 'circle-opacity': 0 },
    });
  }
  // Edit handles for the selected trail. Empty until a trail is selected.
  if (!map.getSource('edit-midpoints')) {
    map.addSource('edit-midpoints', { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: 'edit-midpoints',
      type: 'circle',
      source: 'edit-midpoints',
      paint: EDIT_MIDPOINT_PAINT,
    });
  }
  if (!map.getSource('edit-vertices')) {
    map.addSource('edit-vertices', { type: 'geojson', data: EMPTY_FC });
    map.addLayer({
      id: 'edit-vertices',
      type: 'circle',
      source: 'edit-vertices',
      paint: EDIT_VERTEX_PAINT,
    });
  }
}

function wireClickHandlers(map) {
  map.on('click', 'master-tracks', (e) => {
    if (useStore.getState().tool !== 'select') return;
    const id = e.features[0].properties.id;
    useStore.getState().setSelection({ type: 'trail', id });
    e.preventDefault?.();
  });
  map.on('click', 'master-markers', (e) => {
    if (useStore.getState().tool !== 'select') return;
    const id = e.features[0].properties.id;
    useStore.getState().setSelection({ type: 'marker', id });
    e.preventDefault?.();
  });
  // Click empty space deselects
  map.on('click', (e) => {
    if (useStore.getState().tool !== 'select') return;
    const features = map.queryRenderedFeatures(e.point, {
      layers: ['master-tracks', 'master-markers'],
    });
    if (features.length === 0) useStore.getState().setSelection(null);
  });
  // Hover cursor
  for (const layer of ['master-tracks', 'master-markers']) {
    map.on('mouseenter', layer, () => {
      if (useStore.getState().tool === 'select') map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', layer, () => {
      if (useStore.getState().tool === 'select') map.getCanvas().style.cursor = '';
    });
  }
}

function trailsToGeoJson(trails) {
  return {
    type: 'FeatureCollection',
    features: trails.map((t) => ({
      type: 'Feature',
      id: t.id,
      geometry: { type: 'LineString', coordinates: t.points },
      properties: {
        id: t.id,
        name: t.name,
        color: t.color,
        style: t.style,
        showDistance: t.showDistance,
      },
    })),
  };
}

function markersToGeoJson(markers, trails) {
  const colorByTrail = new Map(trails.map((t) => [t.id, t.color]));
  return {
    type: 'FeatureCollection',
    features: markers.map((m) => ({
      type: 'Feature',
      id: m.id,
      geometry: { type: 'Point', coordinates: [m.lon, m.lat] },
      properties: {
        id: m.id,
        symbol: m.symbol,
        trailId: m.trailId,
        color: colorByTrail.get(m.trailId) ?? '#999',
      },
    })),
  };
}

function recordingToGeoJson(rec) {
  return {
    type: 'FeatureCollection',
    features: rec.segments.map((coords, i) => ({
      type: 'Feature',
      id: `${rec.id}-${i}`,
      geometry: { type: 'LineString', coordinates: coords },
      properties: { recordingId: rec.id },
    })),
  };
}

function editVerticesToGeoJson(trail) {
  return {
    type: 'FeatureCollection',
    features: trail.points.map(([lng, lat], index) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [lng, lat] },
      properties: { trailId: trail.id, color: trail.color, index },
    })),
  };
}

function editMidpointsToGeoJson(trail) {
  const features = [];
  for (let i = 0; i < trail.points.length - 1; i++) {
    const [lng1, lat1] = trail.points[i];
    const [lng2, lat2] = trail.points[i + 1];
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [(lng1 + lng2) / 2, (lat1 + lat2) / 2] },
      properties: { trailId: trail.id, color: trail.color, index: i },
    });
  }
  return { type: 'FeatureCollection', features };
}

// Canvas-generated SDF icons for square and diamond markers.
// text-field symbol layers require a glyphs URL in the style; these custom images
// avoid that dependency while still supporting data-driven icon-color via SDF mode.
function addMarkerImages(map) {
  const SIZE = 28;
  const makeImageData = (drawFn) => {
    const canvas = document.createElement('canvas');
    canvas.width = SIZE;
    canvas.height = SIZE;
    const ctx = canvas.getContext('2d');
    drawFn(ctx, SIZE);
    return ctx.getImageData(0, 0, SIZE, SIZE);
  };

  // White background shapes drawn as plain RGBA — always render white for the border ring.
  if (!map.hasImage('marker-square-bg')) {
    map.addImage('marker-square-bg', makeImageData((ctx, s) => {
      ctx.fillStyle = '#fff';
      ctx.fillRect(4, 4, s - 8, s - 8);
    }));
  }
  if (!map.hasImage('marker-diamond-bg')) {
    map.addImage('marker-diamond-bg', makeImageData((ctx, s) => {
      const m = s / 2, r = s / 2 - 4;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(m, m - r); ctx.lineTo(m + r, m);
      ctx.lineTo(m, m + r); ctx.lineTo(m - r, m);
      ctx.closePath();
      ctx.fill();
    }));
  }

  // SDF shapes drawn smaller than the bg — white pixels become icon-color at render time.
  if (!map.hasImage('marker-square')) {
    map.addImage('marker-square', makeImageData((ctx, s) => {
      ctx.fillStyle = '#fff';
      ctx.fillRect(6, 6, s - 12, s - 12);
    }), { sdf: true });
  }
  if (!map.hasImage('marker-diamond')) {
    map.addImage('marker-diamond', makeImageData((ctx, s) => {
      const m = s / 2, r = s / 2 - 6;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.moveTo(m, m - r); ctx.lineTo(m + r, m);
      ctx.lineTo(m, m + r); ctx.lineTo(m - r, m);
      ctx.closePath();
      ctx.fill();
    }), { sdf: true });
  }
}

function setVisibility(map, layerOrPrefix, visible) {
  // Some master-* layers are split (markers-circle/square/diamond/hit). Apply to all matching.
  const value = visible ? 'visible' : 'none';
  const layers = map.getStyle().layers || [];
  for (const layer of layers) {
    if (layer.id === layerOrPrefix || layer.id.startsWith(`${layerOrPrefix}-`)) {
      map.setLayoutProperty(layer.id, 'visibility', value);
    }
  }
}

function pointsEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i][0] !== b[i][0] || a[i][1] !== b[i][1]) return false;
  }
  return true;
}

function nearestTrailId(trails, lng, lat) {
  // Naive nearest-vertex match. Good enough for a dropdown default; user can change.
  let best = null;
  let bestDist = Infinity;
  for (const t of trails) {
    for (const [x, y] of t.points) {
      const dx = x - lng;
      const dy = y - lat;
      const d = dx * dx + dy * dy;
      if (d < bestDist) {
        bestDist = d;
        best = t.id;
      }
    }
  }
  return best;
}
