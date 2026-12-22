import { useRef, useState } from 'react';
import type Mapbox from '@rnmapbox/maps';
import * as Location from 'expo-location';
import type { LatLng } from '../types';
import { isWithinMapBounds } from '../utils/mapConfig';

/** Tracks where the user is and whether that is on the trail map. */
export function useUserLocation() {
  const positionRef = useRef<LatLng | null>(null);
  const [isOnMap, setIsOnMap] = useState(false);
  const [boundsDisabled, setBoundsDisabled] = useState(false);

  const setPosition = (position: LatLng) => {
    positionRef.current = position;
    const onMap = isWithinMapBounds(position);
    setIsOnMap(onMap);
    return boundsDisabled || onMap;
  };

  return {
    isInBounds: boundsDisabled || isOnMap,
    boundsDisabled,
    getPosition: () => positionRef.current,

    /** Allows using the app away from the trails, for testing. */
    disableBounds: () => setBoundsDisabled(true),

    /** Takes an update from the map. Returns whether the user is in bounds. */
    handleUpdate: ({ coords }: Mapbox.Location) => setPosition(coords),

    /** Asks for permission and finds the user. Returns null if either fails. */
    async locate(): Promise<{ position: LatLng; isInBounds: boolean } | null> {
      try {
        const { granted } = await Location.requestForegroundPermissionsAsync();
        if (!granted) return null;
        const { coords } = await Location.getCurrentPositionAsync({
          accuracy: Location.Accuracy.Balanced,
        });
        return { position: coords, isInBounds: setPosition(coords) };
      } catch {
        // Location services are off or there is no fix yet. The map still works without it.
        return null;
      }
    },
  };
}
