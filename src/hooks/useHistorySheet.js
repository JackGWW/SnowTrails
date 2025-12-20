import { useState, useRef, useCallback } from 'react';
import { HistoryViewMode } from '../utils/constants';

/**
 * Hook for managing history bottom sheet state.
 *
 * @returns {Object} History sheet state and control functions
 */
export function useHistorySheet() {
  const [viewMode, setViewMode] = useState(HistoryViewMode.HIDDEN);
  const [selectedRecording, setSelectedRecording] = useState(null);
  const savedStateRef = useRef(null);

  /**
   * Open the history sheet in list mode.
   * @param {Object} [stateToSave] - Optional state to save for restoration on close
   */
  const open = useCallback((stateToSave) => {
    savedStateRef.current = stateToSave || null;
    setViewMode(HistoryViewMode.LIST);
  }, []);

  /**
   * Select a recording to view in detail mode.
   * @param {Object} recording - The recording to view
   */
  const selectRecording = useCallback((recording) => {
    setSelectedRecording(recording);
    setViewMode(HistoryViewMode.DETAIL);
  }, []);

  /**
   * Go back from detail view to list view.
   */
  const backToList = useCallback(() => {
    setViewMode(HistoryViewMode.LIST);
    setSelectedRecording(null);
  }, []);

  /**
   * Close the history sheet entirely.
   * @returns {Object|null} The saved state from when the sheet was opened
   */
  const close = useCallback(() => {
    setViewMode(HistoryViewMode.HIDDEN);
    setSelectedRecording(null);
    const savedState = savedStateRef.current;
    savedStateRef.current = null;
    return savedState;
  }, []);

  /**
   * Get the saved state without closing.
   * @returns {Object|null}
   */
  const getSavedState = useCallback(() => savedStateRef.current, []);

  return {
    viewMode,
    selectedRecording,
    open,
    selectRecording,
    backToList,
    close,
    getSavedState,
    isHidden: viewMode === HistoryViewMode.HIDDEN,
    isList: viewMode === HistoryViewMode.LIST,
    isDetail: viewMode === HistoryViewMode.DETAIL,
  };
}

