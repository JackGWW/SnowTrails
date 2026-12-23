import { useEffect, useRef, useState } from 'react';
import { AppState, Platform } from 'react-native';
import type Mapbox from '@rnmapbox/maps';
import * as Location from 'expo-location';
import { describeUser, log, track } from '../services/telemetry';
import type { LatLng } from '../types';
import { isWithinMapBounds } from '../utils/mapConfig';

/** Tracks where the user is and whether that is on the trail map. */
export function useUserLocation() {
  const positionRef = useRef<LatLng | null>(null);
  const [isOnMap, setIsOnMap] = useState(false);
  const [boundsDisabled, setBoundsDisabled] = useState(false);
  const [isPermitted, setIsPermitted] = useState(false);

  // The app is also active again after a permission dialog, whoever asked, and after Settings.
  useEffect(() => {
    const check = () =>
      Location.getForegroundPermissionsAsync().then(
        ({ granted }) => setIsPermitted(granted),
        () => {}
      );
    void check();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') void check();
    });
    return () => subscription.remove();
  }, []);

  const setPosition = (position: LatLng) => {
    positionRef.current = position;
    const onMap = isWithinMapBounds(position);
    setIsOnMap(onMap);
    return boundsDisabled || onMap;
  };

  return {
    isInBounds: boundsDisabled || isOnMap,
    boundsDisabled,
    /** Mapbox asks for permission by itself as soon as it has to show the user. */
    isPermitted,
    getPosition: () => positionRef.current,

    /** Allows using the app away from the trails, for testing. */
    disableBounds: () => setBoundsDisabled(true),

    /** Takes an update from the map. Returns whether the user is in bounds. */
    handleUpdate: ({ coords }: Mapbox.Location) => setPosition(coords),

    /** Whether `locate` can do without any system dialog. */
    async canLocateQuietly(): Promise<boolean> {
      try {
        const { granted } = await Location.getForegroundPermissionsAsync();
        if (!granted || Platform.OS !== 'android') return granted;
        // Android offers to turn this on.
        return (await Location.getProviderStatusAsync()).networkAvailable ?? false;
      } catch {
        return false;
      }
    },

    /** Asks for permission and finds the user. Returns null if either fails. */
    async locate(): Promise<{ position: LatLng; isInBounds: boolean } | null> {
      try {
        const { granted, canAskAgain } = await Location.requestForegroundPermissionsAsync();
        track('location_permission_checked', { is_granted: granted, can_ask_again: canAskAgain });
        describeUser({ has_location_permission: granted });
        setIsPermitted(granted);
        if (!granted) return null;
        const start = performance.now();
        const { coords } = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        track('location_found', {
          duration_ms: Math.round(performance.now() - start),
          is_on_map: isWithinMapBounds(coords),
        });
        return { position: coords, isInBounds: setPosition(coords) };
      } catch (error) {
        // Location services are off or there is no fix yet. The map still works without it.
        log('warn', 'Could not find the user', { reason: String(error) });
        return null;
      }
    },
  };
}
