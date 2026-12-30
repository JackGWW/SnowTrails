import allTrailsJson from '../../data/json/all_trails.json';
import type { LatLng } from '../types';
import { METERS_PER_DEGREE, toRadians } from './geo';

export interface SteepSection {
  /** Where it is along the trail going up the hill, from 0 to 1. */
  start: number;
  end: number;
  isVerySteep: boolean;
  /** Whether the ground falls from start to end, where the trail dips on its way up. */
  isDrop: boolean;
}

/** One trail from data/json/all_trails.json. */
export interface Trail {
  id: string;
  trailName: string;
  color: string;
  isDotted: boolean;
  /** Whether its line on the map goes down the hill, so the other way from everything below. */
  isDrawnDownhill: boolean;
  /** What to know about it that the chart doesn't show. Written by hand in data/descriptions.json. */
  description: string;
  /** Whether it has a clear top and bottom. */
  isHill: boolean;
  /** Worked out from the ground heights by data/steepness.py. Always empty for ski trails. */
  steepSections: SteepSection[];
  /** Null for trails whose length isn't shown. Measured going up the hill. */
  details: {
    /** Metres. */
    length: number;
    climb: number;
    descent: number;
  } | null;
  /** Heights in metres, evenly spaced going up the hill. Null for ski trails. */
  profile: number[] | null;
}

export type TrailCollection = GeoJSON.FeatureCollection<GeoJSON.LineString, Trail>;

export const allTrails = allTrailsJson as TrailCollection;

const trailsById = new Map(allTrails.features.map((feature) => [feature.properties.id, feature]));

export const getTrail = (id: string): Trail | null => trailsById.get(id)?.properties ?? null;

/** Paths that aren't trails look like the short paths that are. */
const PATH_COLOR = getTrail('to-river')!.color;
export const getTrailColor = (id: string | null): string =>
  (id && getTrail(id)?.color) || PATH_COLOR;

export function getTrailCoordinates(id: string): LatLng[] {
  const positions = trailsById.get(id)?.geometry.coordinates ?? [];
  return positions.map(([longitude, latitude]) => ({ longitude: longitude!, latitude: latitude! }));
}

/** In the direction of its profile. */
export function getUphillCoordinates({ id, isDrawnDownhill }: Trail): LatLng[] {
  const line = getTrailCoordinates(id);
  return isDrawnDownhill ? line.reverse() : line;
}

/** Squared distance from a point to a line, in degrees of latitude. Good enough to compare with. */
function squaredDistanceTo(id: string, point: LatLng): number {
  const lonScale = Math.cos(toRadians(point.latitude));
  const line = getTrailCoordinates(id).map(({ latitude, longitude }) => ({
    x: (longitude - point.longitude) * lonScale,
    y: latitude - point.latitude,
  }));
  let nearest = Infinity;
  for (let i = 0; i < line.length - 1; i++) {
    const a = line[i]!;
    const b = line[i + 1]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const lengthSquared = dx * dx + dy * dy;
    const t =
      lengthSquared > 0
        ? Math.min(1, Math.max(0, -(a.x * dx + a.y * dy) / lengthSquared))
        : 0;
    nearest = Math.min(nearest, (a.x + t * dx) ** 2 + (a.y + t * dy) ** 2);
  }
  return nearest;
}

/** How far a point is from the nearest trail of any kind, in metres. */
export function getDistanceToTrail(point: LatLng): number {
  const squared = [...trailsById.keys()].map((id) => squaredDistanceTo(id, point));
  return Math.sqrt(Math.min(...squared)) * METERS_PER_DEGREE;
}

/** Which of several trails near a tap was meant. */
export function getNearestTrail(ids: string[], point: LatLng): Trail | null {
  let nearest: { id: string; distance: number } | null = null;
  for (const id of new Set(ids)) {
    const distance = squaredDistanceTo(id, point);
    if (!nearest || distance < nearest.distance) nearest = { id, distance };
  }
  return nearest && getTrail(nearest.id);
}
