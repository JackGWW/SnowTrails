import { useEffect, useRef } from 'react';
import { track } from '../services/telemetry';
import type { useMapCamera } from './useMapCamera';
import type { useUserLocation } from './useUserLocation';

/** Shows the map after this long, loaded or not: trails and the user's location work without it. */
const LONGEST_WAIT_MS = 8000;
/** After a part of the map couldn't be downloaded, the rest is unlikely to come soon. */
const WAIT_AFTER_ERROR_MS = 2500;

interface Options {
  user: Pick<ReturnType<typeof useUserLocation>, 'hasPermission' | 'locate'>;
  camera: Pick<ReturnType<typeof useMapCamera>, 'showUser'>;
  /** Called once, when the map can be shown. */
  onOpen: (result: { isLoaded: boolean }) => void;
}

/** Decides when the map is ready to be seen, and moves it to the user. */
export function useMapOpening({ user, camera, onOpen }: Options) {
  const startedAt = useRef(0);
  const hasLoaded = useRef(false);
  const hasFailed = useRef(false);
  const isOpen = useRef(false);
  const isLocating = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const getDuration = () => Math.round(performance.now() - startedAt.current);

  const locate = async () => {
    if (isLocating.current) return;
    isLocating.current = true;
    const located = await user.locate();
    // Behind the loading screen the map can jump there. Once it is visible it has to glide.
    if (located?.isInBounds) camera.showUser(located.position, { isAnimated: isOpen.current });
  };

  const open = () => {
    if (isOpen.current) return;
    isOpen.current = true;
    clearTimeout(timer.current);
    onOpen({ isLoaded: hasLoaded.current });
    void locate();
  };

  const openWithin = (ms: number) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      track('map_load_timed_out', { duration_ms: getDuration(), has_failed: hasFailed.current });
      open();
    }, ms);
  };

  const start = () => {
    startedAt.current = performance.now();
    openWithin(LONGEST_WAIT_MS);
    // Saves time if we may. Asking for permission waits until there is a map to see.
    void user.hasPermission().then((isGranted) => {
      if (isGranted) void locate();
    });
    return () => clearTimeout(timer.current);
  };
  const startRef = useRef(start);
  useEffect(() => startRef.current(), []);

  return {
    handleMapLoaded() {
      if (hasLoaded.current) return;
      hasLoaded.current = true;
      track('map_loaded', { duration_ms: getDuration() });
      open();
    },

    /** Mapbox calls this for every tile it can't get, so without a connection it runs many times. */
    handleMapLoadingError() {
      if (hasFailed.current) return;
      hasFailed.current = true;
      track('map_load_failed', { duration_ms: getDuration() });
      if (isOpen.current) return;
      openWithin(Math.min(WAIT_AFTER_ERROR_MS, LONGEST_WAIT_MS - getDuration()));
    },
  };
}
