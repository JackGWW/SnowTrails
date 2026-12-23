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
  const [mode, setMode] = useState<LocationMode>('off');
  const [is3D, setIs3D] = useState(false);

  const stopFollowing = () => setMode('off');

  return {
    mode,
    is3D,
    isFollowing: mode !== 'off',
    stopFollowing,
    followWithCompass: () => setMode('compass'),

    /** Off, then follow, then alternates between compass and follow. */
    cycleMode(userPosition: LatLng | null) {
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

    showInitialView(center: LatLng) {
      cameraRef.current?.setCamera({
        centerCoordinate: toPosition(center),
        zoomLevel: MAP_CONFIG.defaultZoom,
        pitch: 0,
        heading: MAP_CONFIG.defaultHeading,
        animationDuration: 0,
      });
    },

    handleCameraChanged({ properties, gestures }: Mapbox.MapState) {
      viewRef.current = properties;
      if (!gestures.isGestureActive) return;
      stopFollowing();
      if (hasMovedMap.current) return;
      hasMovedMap.current = true;
      track('live_map_moved');
    },

    /**
     * Fits a route on the screen. Pass `panelHeight` for a past route shown above the panel that is
     * open now. Without it, there is room for a details panel that is about to open.
     */
    showRoute(coordinates: LatLng[], { panelHeight }: { panelHeight?: number } = {}) {
      const bounds = getBoundsFromCoordinates(coordinates, MIN_ROUTE_SPAN_METERS);
      if (!bounds) return;
      stopFollowing();
      setTimeout(() => {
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
    },

    /** Remembers the current view so that restoreView can return to it. */
    saveView() {
      savedViewRef.current = { mode, view: viewRef.current };
    },

    restoreView() {
      const saved = savedViewRef.current;
      if (!saved) return;
      savedViewRef.current = null;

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
