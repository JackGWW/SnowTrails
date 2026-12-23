import type { LatLng } from '../types';

const EARTH_RADIUS_METERS = 6371000;

export const toRadians = (degrees: number) => degrees * (Math.PI / 180);

/** Metres per degree of latitude. */
export const METERS_PER_DEGREE = EARTH_RADIUS_METERS * toRadians(1);

/** Great-circle distance in metres (haversine). */
export function distanceBetween(a: LatLng, b: LatLng): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(a.latitude)) *
      Math.cos(toRadians(b.latitude)) *
      Math.sin(dLon / 2) ** 2;
  return EARTH_RADIUS_METERS * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
}

/** Initial compass bearing from one point to another, 0-360 degrees. */
export function bearingBetween(start: LatLng, end: LatLng): number {
  const lat1 = toRadians(start.latitude);
  const lat2 = toRadians(end.latitude);
  const dLon = toRadians(end.longitude - start.longitude);
  const y = Math.sin(dLon) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

export interface Bounds {
  /** [longitude, latitude] */
  northEast: [number, number];
  /** [longitude, latitude] */
  southWest: [number, number];
}

/** The bounds can be made to cover a minimum distance, so that short routes aren't blown up. */
export function getBoundsFromCoordinates(
  coordinates: LatLng[],
  minSpanMeters = 0
): Bounds | null {
  if (coordinates.length === 0) return null;

  let minLat = Infinity;
  let maxLat = -Infinity;
  let minLon = Infinity;
  let maxLon = -Infinity;
  for (const { latitude, longitude } of coordinates) {
    minLat = Math.min(minLat, latitude);
    maxLat = Math.max(maxLat, latitude);
    minLon = Math.min(minLon, longitude);
    maxLon = Math.max(maxLon, longitude);
  }
  const minLatSpan = minSpanMeters / METERS_PER_DEGREE;
  const extraLat = Math.max(0, minLatSpan - (maxLat - minLat)) / 2;
  const extraLon =
    Math.max(0, minLatSpan / Math.cos(toRadians(minLat)) - (maxLon - minLon)) / 2;
  return {
    northEast: [maxLon + extraLon, maxLat + extraLat],
    southWest: [minLon - extraLon, minLat - extraLat],
  };
}
