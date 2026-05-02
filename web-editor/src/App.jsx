import { useEffect } from 'react';
import { useStore } from './state/store.js';
import MapView from './map/MapView.jsx';
import Toolbar from './panels/Toolbar.jsx';
import LayerPanel from './panels/LayerPanel.jsx';
import SelectionPanel from './panels/SelectionPanel.jsx';
import TrailList from './panels/TrailList.jsx';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts.js';
import { useDraftAutosave } from './hooks/useDraftAutosave.js';

export default function App() {
  const init = useStore((s) => s.init);
  const loading = useStore((s) => s.loading);

  useEffect(() => {
    init().catch((err) => {
      console.error('init failed', err);
      alert(`Failed to load: ${err.message}`);
    });
  }, [init]);

  useKeyboardShortcuts();
  useDraftAutosave();

  if (loading) {
    return <div className="loading">Loading Trails.gpx and recordings…</div>;
  }

  return (
    <div className="app">
      <Toolbar />
      <div className="main">
        <aside className="left-panel">
          <LayerPanel />
          <TrailList />
        </aside>
        <MapView />
        <aside className="right-panel">
          <SelectionPanel />
        </aside>
      </div>
    </div>
  );
}
