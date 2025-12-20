import { useState, useRef, useEffect, useCallback } from 'react';
import { Animated } from 'react-native';

/**
 * Hook for managing overlay recording state and animation.
 *
 * @returns {Object} Overlay state and control functions
 */
export function useOverlay() {
  const [overlayRecording, setOverlayRecording] = useState(null);
  const animation = useRef(new Animated.Value(0)).current;

  // Animate when overlay changes
  useEffect(() => {
    Animated.spring(animation, {
      toValue: overlayRecording ? 1 : 0,
      useNativeDriver: true,
      tension: 100,
      friction: 12,
    }).start();
  }, [overlayRecording, animation]);

  /**
   * Set a recording as the overlay.
   * @param {Object} recording - The recording to overlay
   */
  const setOverlay = useCallback((recording) => {
    setOverlayRecording(recording);
  }, []);

  /**
   * Clear the overlay recording.
   */
  const clearOverlay = useCallback(() => {
    setOverlayRecording(null);
  }, []);

  return {
    overlayRecording,
    overlayAnimation: animation,
    setOverlay,
    clearOverlay,
    hasOverlay: overlayRecording !== null,
  };
}

