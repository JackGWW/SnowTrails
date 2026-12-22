import type { LatLng } from '../types';

// Public client token (pk.*). It ships in the app, so it is not a secret.
export const MAPBOX_ACCESS_TOKEN =
  'pk.eyJ1IjoiamFja2d3dyIsImEiOiJja2l4dDZ5bnIxZTh1MnNwZmdxODA4cjU1In0.QruuU5HoAnwNtt0UE45GSg';

export const MAP_CONFIG = {
  styleURL: `https://api.mapbox.com/styles/v1/jackgww/ckixum56n651w19npcrja4rnq?access_token=${MAPBOX_ACCESS_TOKEN}`,
  bounds: {
    northEast: { latitude: 44.61, longitude: -80.27 },
    southWest: { latitude: 44.43, longitude: -80.47 },
  },
  /** Where the camera starts when the user is somewhere else. */
  defaultCenter: { latitude: 44.519949, longitude: -80.351933 },
  /** Looks up the hill, which puts the ski clubs at the bottom of the screen. */
  defaultHeading: 210,
  defaultZoom: 15,
  followZoom: 16,
  minZoom: 12,
  maxZoom: 18,
  pitch3D: 45,
  terrainExaggeration: 1.5,
} as const;

export function isWithinMapBounds({ latitude, longitude }: LatLng): boolean {
  const { northEast, southWest } = MAP_CONFIG.bounds;
  return (
    latitude >= southWest.latitude &&
    latitude <= northEast.latitude &&
    longitude >= southWest.longitude &&
    longitude <= northEast.longitude
  );
}
