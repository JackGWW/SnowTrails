import { useState, useCallback } from 'react';
import { LocationMode } from '../utils/constants';

/**
 * Hook for managing location tracking mode (off, follow, compass).
 *
 * @param {Object} options
 * @param {boolean} options.isUserInBounds - Whether user is within map bounds
 * @returns {Object} Location mode state and control functions
 */
export function useLocationMode({ isUserInBounds = true } = {}) {
  const [locationMode, setLocationMode] = useState(LocationMode.OFF);

  /**
   * Cycle through location modes: off -> follow -> compass -> follow -> ...
   * Returns error if user is out of bounds and trying to enable.
   * @returns {{success: boolean, mode?: string, reason?: string}}
   */
  const cycle = useCallback(() => {
    if (!isUserInBounds && locationMode === LocationMode.OFF) {
      return { success: false, reason: 'out_of_bounds' };
    }

    let nextMode;
    if (locationMode === LocationMode.OFF) {
      nextMode = LocationMode.FOLLOW;
    } else if (locationMode === LocationMode.FOLLOW) {
      nextMode = LocationMode.COMPASS;
    } else {
      nextMode = LocationMode.FOLLOW;
    }

    setLocationMode(nextMode);
    return { success: true, mode: nextMode };
  }, [locationMode, isUserInBounds]);

  /**
   * Disable location tracking (set to off).
   */
  const disable = useCallback(() => {
    setLocationMode(LocationMode.OFF);
  }, []);

  /**
   * Enable compass mode directly.
   */
  const enableCompass = useCallback(() => {
    setLocationMode(LocationMode.COMPASS);
  }, []);

  /**
   * Enable follow mode directly.
   */
  const enableFollow = useCallback(() => {
    setLocationMode(LocationMode.FOLLOW);
  }, []);

  /**
   * Set a specific location mode.
   * @param {string} mode - One of LocationMode values
   */
  const setMode = useCallback((mode) => {
    setLocationMode(mode);
  }, []);

  return {
    locationMode,
    cycle,
    disable,
    enableCompass,
    enableFollow,
    setMode,
    isOff: locationMode === LocationMode.OFF,
    isFollow: locationMode === LocationMode.FOLLOW,
    isCompass: locationMode === LocationMode.COMPASS,
  };
}

