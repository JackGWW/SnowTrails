import type { Coordinate, LocationSample } from '../types';

export const START_TIME = Date.UTC(2026, 0, 10, 15, 0, 0);

/** Metres per degree of latitude, as used by utils/geo. */
const METERS_PER_DEGREE = 111194.93;

/** A clean GPS fix the given number of metres north of a fixed point. */
export function sampleAt(metersNorth: number, timestamp: number): LocationSample {
  return {
    latitude: 44.5 + metersNorth / METERS_PER_DEGREE,
    longitude: -80.35,
    altitude: 300,
    accuracy: 5,
    verticalAccuracy: 3,
    speed: 1,
    timestamp,
  };
}

export function coordinateAt(metersNorth: number, timestamp = START_TIME): Coordinate {
  return { ...sampleAt(metersNorth, timestamp), heading: null, rawAltitude: null };
}
