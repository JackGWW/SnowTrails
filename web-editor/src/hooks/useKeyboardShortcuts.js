import { useEffect } from 'react';
import { useStore } from '../state/store.js';

export function useKeyboardShortcuts() {
  useEffect(() => {
    const handler = (e) => {
      // Ignore when typing in inputs
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target.tagName)) return;
      if (e.target.isContentEditable) return;

      const meta = e.metaKey || e.ctrlKey;
      const state = useStore.getState();

      if (meta && e.key === 's') {
        e.preventDefault();
        state.save().then((r) => {
          if (!r.matches) console.warn('save written but readback differs');
        });
        return;
      }

      if (meta && e.key === 'z') {
        e.preventDefault();
        state.undo();
        return;
      }

      if (e.key === 'Escape') {
        state.setSelection(null);
        if (state.tool !== 'select') state.setTool('select');
        return;
      }

      if (e.key === 't' || e.key === 'T') state.setTool('add-track');
      if (e.key === 'm' || e.key === 'M') state.setTool('add-marker');
      if (e.key === 'v' || e.key === 'V') state.setTool('select');
      if ((e.key === 'e' || e.key === 'E') && state.selection?.type === 'trail') {
        state.setTool('extend-track');
      }

      if ((e.key === 'Delete' || e.key === 'Backspace') && state.selection) {
        e.preventDefault();
        if (state.selection.type === 'trail') state.deleteTrail(state.selection.id);
        if (state.selection.type === 'marker') state.deleteMarker(state.selection.id);
      }
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  }, []);
}
