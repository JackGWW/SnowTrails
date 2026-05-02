import { useState } from 'react';
import { useStore, PALETTE, SYMBOLS } from '../state/store.js';
import { slugify } from '../lib/gpx.js';

export default function SelectionPanel() {
  const selection = useStore((s) => s.selection);
  const trails = useStore((s) => s.trails);
  const markers = useStore((s) => s.markers);

  if (!selection) {
    return (
      <section className="selection-panel panel-section dim">
        <p>Click a track or marker to edit.</p>
        <p>
          Hotkeys: <kbd>V</kbd> select &middot; <kbd>T</kbd> add track &middot; <kbd>E</kbd> extend track
          &middot; <kbd>M</kbd> add marker &middot; <kbd>Cmd+Z</kbd> undo &middot; <kbd>Cmd+S</kbd> save
          &middot; <kbd>Esc</kbd> cancel &middot; <kbd>Del</kbd> remove selection
        </p>
      </section>
    );
  }

  if (selection.type === 'trail') {
    const trail = trails.find((t) => t.id === selection.id);
    if (!trail) return null;
    return <TrailEditor trail={trail} />;
  }
  if (selection.type === 'marker') {
    const marker = markers.find((m) => m.id === selection.id);
    if (!marker) return null;
    return <MarkerEditor marker={marker} trails={trails} />;
  }
  return null;
}

function TrailEditor({ trail }) {
  const updateTrail = useStore((s) => s.updateTrail);
  const renameTrailId = useStore((s) => s.renameTrailId);
  const trails = useStore((s) => s.trails);
  const deleteTrail = useStore((s) => s.deleteTrail);
  const setTool = useStore((s) => s.setTool);

  const [draftId, setDraftId] = useState(null); // null = not editing

  const commitId = () => {
    if (draftId === null) return;
    const cleaned = slugify(draftId) || trail.id;
    const collision = cleaned !== trail.id && trails.some((t) => t.id === cleaned);
    if (!collision) renameTrailId(trail.id, cleaned);
    setDraftId(null);
  };

  return (
    <section className="selection-panel panel-section">
      <h3>Track</h3>

      <label>
        Name
        <input
          type="text"
          value={trail.name}
          onChange={(e) => updateTrail(trail.id, { name: e.target.value })}
        />
      </label>

      <label>
        ID <span className="dim">(slug)</span>
        <input
          type="text"
          value={draftId ?? trail.id}
          onChange={(e) => setDraftId(e.target.value)}
          onBlur={commitId}
          onKeyDown={(e) => { if (e.key === 'Enter') { e.target.blur(); } else if (e.key === 'Escape') { setDraftId(null); e.target.blur(); } }}
        />
      </label>

      <label>Color</label>
      <div className="palette">
        {PALETTE.map((c) => (
          <button
            key={c}
            className={'swatch' + (trail.color.toUpperCase() === c.toUpperCase() ? ' selected' : '')}
            style={{ backgroundColor: c }}
            onClick={() => updateTrail(trail.id, { color: c })}
            title={c}
          />
        ))}
      </div>

      <label>
        Style
        <select
          value={trail.style}
          onChange={(e) => updateTrail(trail.id, { style: e.target.value })}
        >
          <option value="solid">Solid</option>
          <option value="dotted">Dotted</option>
        </select>
      </label>

      <label className="check">
        <input
          type="checkbox"
          checked={trail.showDistance}
          onChange={(e) => updateTrail(trail.id, { showDistance: e.target.checked })}
        />
        Show distance / elevation in app
      </label>

      <div className="dim">{trail.points.length} points</div>
      <div className="dim">
        Drag a vertex to move it. Drag a midpoint to insert. Right-click a vertex to delete.
      </div>

      <button onClick={() => setTool('extend-track')} title="Hotkey: E">
        Extend track
      </button>
      <button className="danger" onClick={() => deleteTrail(trail.id)}>
        Delete track
      </button>
    </section>
  );
}

function MarkerEditor({ marker, trails }) {
  const updateMarker = useStore((s) => s.updateMarker);
  const deleteMarker = useStore((s) => s.deleteMarker);

  const sortedTrails = [...trails].sort((a, b) => a.name.localeCompare(b.name));

  return (
    <section className="selection-panel panel-section">
      <h3>Marker</h3>

      <label>
        Symbol
        <select
          value={marker.symbol}
          onChange={(e) => updateMarker(marker.id, { symbol: e.target.value })}
        >
          {SYMBOLS.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </label>

      <label>
        Trail
        <select
          value={marker.trailId}
          onChange={(e) => updateMarker(marker.id, { trailId: e.target.value })}
        >
          <option value="">— none (orphan) —</option>
          {sortedTrails.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      </label>

      <div className="dim">
        {marker.lat.toFixed(6)}, {marker.lon.toFixed(6)}
      </div>

      <button className="danger" onClick={() => deleteMarker(marker.id)}>
        Delete marker
      </button>
    </section>
  );
}
