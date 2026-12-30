import { useRef, useState, type RefObject } from 'react';
import { useWindowDimensions } from 'react-native';
import type Mapbox from '@rnmapbox/maps';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { track } from '../services/telemetry';
import type { LatLng, LocationMode } from '../types';
import { getBoundsFromCoordinates } from '../utils/geo';
import { MAP_CONFIG } from '../utils/mapConfig';

const ANIMATION_MS = 500;
const ROUTE_SIDE_PADDING = 44;
/** Room above a route, below the status bar. */
const TOP_SPACE = 36;
/** Room for a details panel below a route, but never so much that small screens zoom far out. */
const PANEL_SPACE = 340;
const PANEL_SCREEN_FRACTION = 0.52;
/** Room for a past route's name above it. */
const NAME_SPACE = 52;
/** Room between a route and the panel below it, for Mapbox's logo. */
const LOGO_SPACE = 36;
const MIN_ROUTE_SPAN_METERS = 400;
/** Lets the camera stop following the user before it is moved somewhere else. */
const STOP_FOLLOWING_DELAY_MS = 50;

const toPosition = ({ latitude, longitude }: LatLng) => [longitude, latitude];

/** Where the map opens, before the user has been found. */
export const INITIAL_VIEW = {
  centerCoordinate: toPosition(MAP_CONFIG.defaultCenter),
  zoomLevel: MAP_CONFIG.defaultZoom,
  heading: MAP_CONFIG.defaultHeading,
  pitch: 0,
};

/** Owns the camera: whether it follows the user, its tilt, and moving it around. */
export function useMapCamera(cameraRef: RefObject<Mapbox.Camera | null>) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const viewRef = useRef<Mapbox.MapState['properties'] | null>(null);
  const savedViewRef = useRef<{
    mode: LocationMode;
    view: Mapbox.MapState['properties'] | null;
  } | null>(null);
  const hasMovedMap = useRef(false);
  /** Whether the map has been put to use, so that a late location must not move it. */
  const isInUse = useRef(false);
  const [mode, setModeState] = useState<LocationMode>('off');
  /** The same, for what happens before the next render. */
  const currentMode = useRef<LocationMode>('off');
  const [is3D, setIs3D] = useState(false);

  const moveTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const setMode = (next: LocationMode) => {
    currentMode.current = next;
    setModeState(next);
  };
  const stopFollowing = () => setMode('off');

  /**
   * Fits a route on the screen. Pass `panelHeight` for a past route shown above the panel that is
   * open now. Without it, there is room for a details panel that is about to open.
   */
  const showRoute = (
    coordinates: LatLng[],
    { panelHeight }: { panelHeight?: number } = {}
  ) => {
    const bounds = getBoundsFromCoordinates(coordinates, MIN_ROUTE_SPAN_METERS);
    if (!bounds) return;
    isInUse.current = true;
    stopFollowing();
    clearTimeout(moveTimer.current);
    moveTimer.current = setTimeout(() => {
      cameraRef.current?.fitBounds(
        bounds.northEast,
        bounds.southWest,
        [
          insets.top + TOP_SPACE + (panelHeight === undefined ? 0 : NAME_SPACE),
          ROUTE_SIDE_PADDING,
          panelHeight === undefined
            ? Math.min(PANEL_SPACE, windowHeight * PANEL_SCREEN_FRACTION)
            : panelHeight + LOGO_SPACE,
          ROUTE_SIDE_PADDING,
        ],
        ANIMATION_MS
      );
    }, STOP_FOLLOWING_DELAY_MS);
  };

  /** Remembers the current view so that restoreView can return to it. */
  const saveView = () => {
    isInUse.current = true;
    savedViewRef.current = { mode: currentMode.current, view: viewRef.current };
  };

  return {
    mode,
    is3D,
    isFollowing: mode !== 'off',
    stopFollowing,
    followWithCompass() {
      isInUse.current = true;
      setMode('compass');
    },

    /** Off, then follow, then alternates between compass and follow. */
    cycleMode(userPosition: LatLng | null) {
      isInUse.current = true;
      const nextMode = mode === 'follow' ? 'compass' : 'follow';
      setMode(nextMode);
      track('location_mode_changed', { mode: nextMode });
      if (nextMode === 'compass') return;
      if (userPosition) {
        cameraRef.current?.setCamera({
          centerCoordinate: toPosition(userPosition),
          animationDuration: ANIMATION_MS,
        });
      }
    },

    toggle3D() {
      setIs3D(!is3D);
      track('map_3d_toggled', { is_3d: !is3D });
      cameraRef.current?.setCamera({
        pitch: is3D ? 0 : MAP_CONFIG.pitch3D,
        animationDuration: ANIMATION_MS,
      });
    },

    /** Moves the opening view to the user, unless the map is already in use. */
    showUser(position: LatLng, { isAnimated }: { isAnimated: boolean }) {
      if (isInUse.current) return;
      cameraRef.current?.setCamera({
        ...INITIAL_VIEW,
        centerCoordinate: toPosition(position),
        // Leaves the tilt alone, in case 3D was turned on in the meantime.
        pitch: undefined,
        animationDuration: isAnimated ? ANIMATION_MS : 0,
      });
    },

    /** Mapbox doesn't report every gesture on Android, such as a double tap. */
    handleTouch() {
      isInUse.current = true;
    },

    handleCameraChanged({ properties, gestures }: Mapbox.MapState) {
      viewRef.current = properties;
      if (!gestures.isGestureActive) return;
      stopFollowing();
      if (hasMovedMap.current) return;
      hasMovedMap.current = true;
      track('live_map_moved');
    },

    showRoute,
    saveView,

    /**
     * Shows a route to someone the map was following, until restoreView. Returns whether it was.
     */
    leaveUser(coordinates: LatLng[], options: { panelHeight?: number }) {
      if (currentMode.current === 'off') return false;
      saveView();
      showRoute(coordinates, options);
      return true;
    },

    restoreView() {
      const saved = savedViewRef.current;
      if (!saved) return;
      savedViewRef.current = null;
      // It may be only just about to move away from it.
      clearTimeout(moveTimer.current);

      // When following the user, the camera finds its own way back.
      if (saved.mode === 'off' && saved.view) {
        cameraRef.current?.setCamera({
          centerCoordinate: saved.view.center,
          zoomLevel: saved.view.zoom,
          pitch: saved.view.pitch,
          heading: saved.view.heading,
          animationDuration: ANIMATION_MS,
        });
      }
      setMode(saved.mode);
    },
  };
}
