import type { LatLng } from '../types';

// Public client token (pk.*). It ships in the app, so it is not a secret.
export const MAPBOX_ACCESS_TOKEN =
  'pk.eyJ1IjoiamFja2d3dyIsImEiOiJja2l4dDZ5bnIxZTh1MnNwZmdxODA4cjU1In0.QruuU5HoAnwNtt0UE45GSg';

export const MAP_CONFIG = {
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

/**
 * The part of the map that is saved on the phone: the trails and about a kilometre around them.
 * After changing any of this, change the name too, so that phones download it again.
 */
export const OFFLINE_MAP = {
  name: 'trails-1',
  /** Published in Mapbox Studio. `winterStyle.json` is based on it, and has the same sources. */
  styleURL: 'mapbox://styles/jackgww/ckixum56n651w19npcrja4rnq',
  /** The heights, for the hill shading and the 3D view, which that style lacks. */
  tilesets: ['mapbox://mapbox.mapbox-terrain-dem-v1'],
  /** North-east, then south-west. */
  bounds: [
    [-80.314, 44.545],
    [-80.409, 44.498],
  ] as [[number, number], [number, number]],
  /** As far as the map zooms out. Any less adds hundreds of megabytes: those tiles span the world. */
  minZoom: MAP_CONFIG.minZoom,
  maxZoom: 16,
};

export function isWithinMapBounds({ latitude, longitude }: LatLng): boolean {
  const { northEast, southWest } = MAP_CONFIG.bounds;
  return (
    latitude >= southWest.latitude &&
    latitude <= northEast.latitude &&
    longitude >= southWest.longitude &&
    longitude <= northEast.longitude
  );
}
