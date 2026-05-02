import { useEffect } from 'react';
import { useStore } from '../state/store.js';

const INTERVAL_MS = 30_000;

export function useDraftAutosave() {
  useEffect(() => {
    const id = setInterval(() => {
      useStore.getState().saveDraft().catch((err) => console.warn('autosave draft failed', err));
    }, INTERVAL_MS);
    return () => clearInterval(id);
  }, []);

  // Warn before unload if dirty
  useEffect(() => {
    const handler = (e) => {
      if (useStore.getState().dirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    };
    window.addEventListener('beforeunload', handler);
    return () => window.removeEventListener('beforeunload', handler);
  }, []);
}
