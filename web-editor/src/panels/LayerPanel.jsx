import { useRef, useEffect } from 'react';
import { useStore } from '../state/store.js';

export default function LayerPanel() {
  const recordings = useStore((s) => s.recordings);
  const visibility = useStore((s) => s.layerVisibility);
  const basemap = useStore((s) => s.basemap);
  const setBasemap = useStore((s) => s.setBasemap);
  const toggleTracks = useStore((s) => s.toggleMasterTracks);
  const toggleMarkers = useStore((s) => s.toggleMasterMarkers);
  const toggleRecording = useStore((s) => s.toggleRecording);
  const setAllRecordingsVisible = useStore((s) => s.setAllRecordingsVisible);

  const visibleCount = recordings.filter((r) => visibility.recordings[r.id] ?? true).length;
  const allOn = recordings.length > 0 && visibleCount === recordings.length;
  const noneOn = visibleCount === 0;
  const allRef = useRef(null);
  useEffect(() => {
    if (allRef.current) allRef.current.indeterminate = !allOn && !noneOn;
  }, [allOn, noneOn]);

  return (
    <section className="layer-panel panel-section">
      <h4>Basemap</h4>
      <select value={basemap} onChange={(e) => setBasemap(e.target.value)}>
        <option value="satellite">Satellite</option>
        <option value="topo">Topographic</option>
      </select>

      <h4>Master</h4>
      <label className="check">
        <input type="checkbox" checked={visibility.masterTracks} onChange={toggleTracks} />
        Tracks
      </label>
      <label className="check">
        <input type="checkbox" checked={visibility.masterMarkers} onChange={toggleMarkers} />
        Markers
      </label>

      <h4>Recordings</h4>
      {recordings.length === 0 && <div className="dim">no recordings loaded</div>}
      {recordings.length > 0 && (
        <label className="check all-recordings">
          <input
            ref={allRef}
            type="checkbox"
            checked={allOn}
            onChange={() => setAllRecordingsVisible(!allOn)}
          />
          <strong>All</strong>
          <span className="dim">
            ({visibleCount}/{recordings.length})
          </span>
        </label>
      )}
      {recordings.map((r) => (
        <label key={r.id} className="check">
          <input
            type="checkbox"
            checked={visibility.recordings[r.id] ?? true}
            onChange={() => toggleRecording(r.id)}
          />
          {r.id}
        </label>
      ))}
    </section>
  );
}
