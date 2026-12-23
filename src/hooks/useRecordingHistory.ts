import { useCallback, useEffect, useState } from 'react';
import { showToast } from '../components/map/ToastConfig';
import { getRecordingStore, legacyImport, reportRecordingError } from '../services/recording';
import { describeUser, track } from '../services/telemetry';
import type { HistoryViewMode, Recording, RecordingSummary } from '../types';
import { toRouteProperties } from '../utils/routeProperties';

async function loadRecording(id: string): Promise<Recording> {
  const store = await getRecordingStore();
  const recording = await store.getRecording(id);
  if (!recording) throw new Error(`Recording ${id} is missing`);
  return recording;
}

/** Saved recordings, and which of them the history sheet is showing. */
export function useRecordingHistory() {
  const [recordings, setRecordings] = useState<RecordingSummary[]>([]);
  const [isImporting, setIsImporting] = useState(true);
  const [viewMode, setViewMode] = useState<HistoryViewMode>('hidden');
  const [selected, setSelected] = useState<Recording | null>(null);

  const reload = useCallback(async () => {
    try {
      const store = await getRecordingStore();
      const saved = await store.listRecordings();
      setRecordings(saved);
      describeUser({ recording_count: saved.length });
    } catch (error) {
      reportRecordingError(error, 'list');
      showToast('error', 'Could not load your recordings');
    }
  }, []);

  useEffect(() => {
    void legacyImport.then(reload).then(() => setIsImporting(false));
  }, [reload]);

  const showList = () => {
    setSelected(null);
    setViewMode('list');
  };

  return {
    recordings,
    /** True while recordings from an older version may still be missing from the list. */
    isImporting,
    viewMode,
    selected,
    isViewingRoute: viewMode === 'detail',
    reload,
    showList,

    close() {
      setSelected(null);
      setViewMode('hidden');
    },

    /** Loads the route and shows it. Returns null if it could not be loaded. */
    async select(id: string): Promise<Recording | null> {
      try {
        const recording = await loadRecording(id);
        setSelected(recording);
        setViewMode('detail');
        track('recording_opened', toRouteProperties(recording.stats));
        return recording;
      } catch (error) {
        reportRecordingError(error, 'open');
        showToast('error', 'Could not open this recording');
        return null;
      }
    },

    async remove(id: string) {
      setRecordings((current) => current.filter((recording) => recording.id !== id));
      try {
        const store = await getRecordingStore();
        await store.deleteRecording(id);
        track('recording_deleted');
      } catch (error) {
        reportRecordingError(error, 'delete');
        showToast('error', 'Failed to delete recording');
        await reload();
      }
    },
  };
}
