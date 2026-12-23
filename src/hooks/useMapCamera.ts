import { useRef, useState, type RefObject } from 'react';
import type Mapbox from '@rnmapbox/maps';
import { track } from '../services/telemetry';
import type { LatLng, LocationMode } from '../types';
import { getBoundsFromCoordinates } from '../utils/geo';
import { MAP_CONFIG } from '../utils/mapConfig';

const ANIMATION_MS = 500;
const ROUTE_PADDING = 80;
/** Lets the camera stop following the user before it is moved somewhere else. */
const STOP_FOLLOWING_DELAY_MS = 50;

const toPosition = ({ latitude, longitude }: LatLng) => [longitude, latitude];

/** Owns the camera: whether it follows the user, its tilt, and moving it around. */
export function useMapCamera(cameraRef: RefObject<Mapbox.Camera | null>) {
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

    showRoute(coordinates: LatLng[]) {
      const bounds = getBoundsFromCoordinates(coordinates);
      if (!bounds) return;
      stopFollowing();
      setTimeout(() => {
        cameraRef.current?.fitBounds(
          bounds.northEast,
          bounds.southWest,
          ROUTE_PADDING,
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
