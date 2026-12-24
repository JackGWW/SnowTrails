import { useEffect, useEffectEvent, useRef } from 'react';
import { AppState } from 'react-native';
import { saveOfflineMap } from '../services/offlineMap';
import { track } from '../services/telemetry';
import type { useMapCamera } from './useMapCamera';
import type { useUserLocation } from './useUserLocation';

/** Shows the map after this long, loaded or not: the rest of the app works without it. */
const LONGEST_WAIT_MS = 8000;
/** After a part of the map couldn't be downloaded, the rest is unlikely to come soon. */
const WAIT_AFTER_ERROR_MS = 2500;

interface Options {
  user: Pick<ReturnType<typeof useUserLocation>, 'canLocateQuietly' | 'locate'>;
  camera: Pick<ReturnType<typeof useMapCamera>, 'showUser'>;
  /** Whether nothing covers the map any more, so that system dialogs can come up. */
  isUncovered: boolean;
  /** Called once, when the map can be shown. */
  onOpen: () => void;
}

/** Decides when the map is ready to be seen, and moves it to the user. */
export function useMapOpening({ user, camera, isUncovered, onOpen }: Options) {
  const startedAt = useRef(0);
  const opensAt = useRef(0);
  const pausedAt = useRef<number | null>(null);
  const hasLoaded = useRef(false);
  const hasFailed = useRef(false);
  const isOpen = useRef(false);
  const isLocating = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  /** Without the time that the app was in the background. */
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
    onOpen();
  };

  const openWithin = (ms: number) => {
    clearTimeout(timer.current);
    opensAt.current = performance.now() + ms;
    timer.current = setTimeout(() => {
      track('map_load_timed_out', { duration_ms: getDuration(), has_failed: hasFailed.current });
      open();
    }, ms);
  };

  /** Mapbox loads nothing in the background, so that time doesn't count. */
  const handleAppState = useEffectEvent((state: string | null | undefined) => {
    if (isOpen.current) return;
    if (state === 'background') {
      pausedAt.current ??= performance.now();
      clearTimeout(timer.current);
    } else if (state === 'active' && pausedAt.current !== null) {
      startedAt.current += performance.now() - pausedAt.current;
      pausedAt.current = null;
      openWithin(hasFailed.current ? WAIT_AFTER_ERROR_MS : LONGEST_WAIT_MS);
    }
  });

  const handleStart = useEffectEvent(() => {
    startedAt.current = performance.now();
    openWithin(LONGEST_WAIT_MS);
    // The app can also be started in the background, to go on with a recording.
    handleAppState(AppState.currentState);
    void user.canLocateQuietly().then((isQuiet) => {
      if (isQuiet) void locate();
    });
  });

  useEffect(() => {
    handleStart();
    const subscription = AppState.addEventListener('change', (state) => handleAppState(state));
    return () => {
      subscription.remove();
      clearTimeout(timer.current);
    };
  }, []);

  // Android pauses the app behind a system dialog, which would freeze the loading screen.
  const handleUncovered = useEffectEvent(() => void locate());
  useEffect(() => {
    if (isUncovered) handleUncovered();
  }, [isUncovered]);

  return {
    handleMapLoaded() {
      if (hasLoaded.current) return;
      hasLoaded.current = true;
      track('map_loaded', { duration_ms: getDuration() });
      open();
      // There is a connection now, and the user isn't waiting for the map any more.
      void saveOfflineMap();
    },

    /** Mapbox calls this for every tile it can't get, so without a connection it runs many times. */
    handleMapLoadingError() {
      if (hasFailed.current) return;
      hasFailed.current = true;
      track('map_load_failed', { duration_ms: getDuration() });
      if (isOpen.current || pausedAt.current !== null) return;
      openWithin(Math.min(WAIT_AFTER_ERROR_MS, opensAt.current - performance.now()));
    },
  };
}
