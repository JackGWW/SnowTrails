import { useState, useRef, useEffect, useCallback } from 'react';
import * as Crypto from 'expo-crypto';
import { createGPSFilter } from '../services/GPSFilter';
import {
  requestForegroundPermissions,
  startTracking,
  stopTracking,
  subscribeToLocationUpdates,
  calculateIncrementalDistance,
  createElevationGainAccumulator,
} from '../services/LocationTracker';
import { RecordingState } from '../utils/constants';

/**
 * Hook for managing route recording state and operations.
 *
 * @param {Object} options
 * @param {Function} [options.onRecordingStart] - Called when recording starts
 * @returns {Object} Recording state and control functions
 */
export function useRecording({ onRecordingStart } = {}) {
  const [recordingState, setRecordingState] = useState(RecordingState.IDLE);
  const [coordinates, setCoordinates] = useState([]);
  const [currentRoutePosition, setCurrentRoutePosition] = useState(null);
  const [distance, setDistance] = useState(0);
  const [elevationGain, setElevationGain] = useState(0);
  const [elapsedTime, setElapsedTime] = useState(0);

  const startTimeRef = useRef(null);
  const pausedTimeRef = useRef(0);
  const timerRef = useRef(null);
  const unsubscribeRef = useRef(null);
  const gpsFilterRef = useRef(createGPSFilter());
  // Buffer small altitude gains so slow climbs count without GPS jitter.
  const gainAccumulatorRef = useRef(createElevationGainAccumulator());

  // Timer effect - updates elapsed time every second while recording
  useEffect(() => {
    if (recordingState === RecordingState.RECORDING) {
      timerRef.current = setInterval(() => {
        const now = Date.now();
        const elapsed = Math.floor((now - startTimeRef.current) / 1000) + pausedTimeRef.current;
        setElapsedTime(elapsed);
      }, 1000);
    } else {
      if (timerRef.current) {
        clearInterval(timerRef.current);
        timerRef.current = null;
      }
    }

    return () => {
      if (timerRef.current) {
        clearInterval(timerRef.current);
      }
    };
  }, [recordingState]);

  // Handle new location updates - O(1) incremental calculation
  const handleLocationUpdate = useCallback(
    (location) => {
      const filter = gpsFilterRef.current ?? createGPSFilter();
      gpsFilterRef.current = filter;

      const { displayCoordinate, recordedCoordinate } = filter.processSample(location);

      if (displayCoordinate) {
        setCurrentRoutePosition(displayCoordinate);
      }

      if (recordingState !== RecordingState.RECORDING) return;

      if (recordedCoordinate) {
        setCoordinates((prev) => {
          const lastCoord = prev[prev.length - 1];
          if (lastCoord) {
            // Incremental updates - O(1) instead of O(n)
            setDistance((d) => d + calculateIncrementalDistance(lastCoord, recordedCoordinate));
            const gainIncrement = gainAccumulatorRef.current.add(
              lastCoord,
              recordedCoordinate
            );
            if (gainIncrement > 0) {
              setElevationGain((e) => e + gainIncrement);
            }
          }
          return [...prev, recordedCoordinate];
        });
      }
    },
    [recordingState]
  );

  // Subscribe to location updates when recording
  useEffect(() => {
    if (recordingState === RecordingState.RECORDING) {
      unsubscribeRef.current = subscribeToLocationUpdates(handleLocationUpdate);
    }

    return () => {
      if (unsubscribeRef.current) {
        unsubscribeRef.current();
        unsubscribeRef.current = null;
      }
    };
  }, [recordingState, handleLocationUpdate]);

  /**
   * Start a new recording session.
   * @returns {Promise<{success: boolean, reason?: string}>}
   */
  const start = useCallback(async () => {
    const permResult = await requestForegroundPermissions();
    if (!permResult.granted) {
      return { success: false, reason: 'permission' };
    }

    const started = await startTracking();
    if (!started) {
      return { success: false, reason: 'tracking' };
    }

    gpsFilterRef.current = createGPSFilter();
    gainAccumulatorRef.current = createElevationGainAccumulator();
    setCurrentRoutePosition(null);
    startTimeRef.current = Date.now();
    pausedTimeRef.current = 0;
    setRecordingState(RecordingState.RECORDING);
    onRecordingStart?.();
    return { success: true };
  }, [onRecordingStart]);

  /**
   * Pause the current recording.
   */
  const pause = useCallback(async () => {
    await stopTracking();
    pausedTimeRef.current = elapsedTime;
    setRecordingState(RecordingState.PAUSED);
  }, [elapsedTime]);

  /**
   * Resume a paused recording.
   * Anchors the GPS filter to the last recorded position to handle any
   * movement during pause - prevents "teleport" lines and stale filter state.
   * @returns {Promise<boolean>}
   */
  const resume = useCallback(async () => {
    const started = await startTracking();
    if (!started) return false;

    // Anchor filter to last recorded position
    // This handles movement during pause: user stops to take photos, rests, etc.
    // Without this, the filter's internal state drifts during pause and the first
    // point after resume could create a jump or be rejected as unrealistic speed
    const lastCoord = coordinates[coordinates.length - 1];
    if (lastCoord) {
      gpsFilterRef.current.reset(lastCoord);
    } else {
      // Edge case: paused before any coordinates were recorded
      gpsFilterRef.current = createGPSFilter();
    }

    startTimeRef.current = Date.now();
    setRecordingState(RecordingState.RECORDING);
    return true;
  }, [coordinates]);

  /**
   * Reset the recording session to initial state.
   */
  const reset = useCallback(async () => {
    await stopTracking();
    setRecordingState(RecordingState.IDLE);
    setCoordinates([]);
    setCurrentRoutePosition(null);
    setDistance(0);
    setElevationGain(0);
    setElapsedTime(0);
    startTimeRef.current = null;
    pausedTimeRef.current = 0;
    gpsFilterRef.current = createGPSFilter();
    gainAccumulatorRef.current = createElevationGainAccumulator();
  }, []);

  /**
   * Get the current recording data for saving.
   * @param {string} name - Recording name
   * @param {number} timestamp - Recording timestamp
   * @returns {Object} Recording data object
   */
  const getRecordingData = useCallback(
    (name, timestamp) => ({
      id: Crypto.randomUUID(),
      name,
      date: timestamp,
      coordinates,
      stats: {
        distance,
        elevationGain,
        elapsedTime,
      },
    }),
    [coordinates, distance, elevationGain, elapsedTime]
  );

  /**
   * Get the start timestamp of the current recording.
   * @returns {number|null}
   */
  const getStartTime = useCallback(() => startTimeRef.current, []);

  // Compute display coordinates (includes current position when recording)
  const displayCoordinates =
    recordingState === RecordingState.RECORDING &&
    currentRoutePosition &&
    coordinates.length > 0
      ? [...coordinates, currentRoutePosition]
      : coordinates;

  return {
    // State
    recordingState,
    coordinates,
    currentRoutePosition,
    displayCoordinates,
    distance,
    elevationGain,
    elapsedTime,

    // Actions
    start,
    pause,
    resume,
    reset,
    getRecordingData,
    getStartTime,

    // Derived state
    isRecording: recordingState === RecordingState.RECORDING,
    isPaused: recordingState === RecordingState.PAUSED,
    isIdle: recordingState === RecordingState.IDLE,
    hasRoute: displayCoordinates.length > 1,
  };
}
