import { useEffect } from 'react';
import { AppState } from 'react-native';
import * as Location from 'expo-location';
import { guide } from '../services/guide';
import type { Heading } from '../services/RouteGuide';

/** Degrees from magnetic to true north at the trails, for when the phone doesn't work it out. */
const DECLINATION = -10;
/** Of the levels that expo-location has. On iPhones 2 is within 35 degrees and 1 within 50. */
const GOOD_ACCURACY = 2;
const ROUGH_ACCURACY = 1;

/** Null if the compass is off by so much that it says nothing. */
export function readHeading({
  trueHeading,
  magHeading,
  accuracy,
}: Location.LocationHeadingObject): Heading | null {
  if (accuracy < ROUGH_ACCURACY) return null;
  const bearing = trueHeading >= 0 ? trueHeading : (magHeading + DECLINATION + 360) % 360;
  return { bearing, isRough: accuracy < GOOD_ACCURACY };
}

/**
 * Tells the guide which way the phone points, while the app is on screen. The map has a heading as
 * well, but it doesn't say how accurate that is, and on Android it is the way they are walking.
 */
export function useCompass(isNeeded: boolean) {
  useEffect(() => {
    if (!isNeeded) return;
    let stop: (() => void) | null = null;

    const start = () => {
      let isOn = true;
      const update = (heading: Heading | null) => {
        if (isOn) guide.setHeading(heading);
      };
      const watch = Location.watchHeadingAsync(
        (heading) => update(readHeading(heading)),
        () => update(null)
      ).catch(() => null); // Without a compass, the way they walk has to do.
      return () => {
        update(null);
        isOn = false;
        void watch.then((subscription) => subscription?.remove());
      };
    };
    const listen = (isOnScreen: boolean) => {
      if (isOnScreen) stop ??= start();
      else {
        stop?.();
        stop = null;
      }
    };

    listen(AppState.currentState !== 'background');
    const subscription = AppState.addEventListener('change', (state) =>
      listen(state !== 'background')
    );
    return () => {
      subscription.remove();
      stop?.();
    };
  }, [isNeeded]);
}
