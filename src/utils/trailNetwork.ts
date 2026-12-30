import trailNetworkJson from '../../data/json/trail_network.json';
import type { LatLng } from '../types';
import { distanceBetween, METERS_PER_DEGREE, toRadians } from './geo';
import { getTrail } from './trails';

/** 1 goes along a stretch the way it is stored, and -1 the other way. */
export type Direction = 1 | -1;
export type Step = readonly [stretch: number, direction: Direction];

/** A piece of trail between two junctions. data/network.py joins the trails up into these. */
interface Stretch {
  /** Two where trails share a path. None for a path that Trails.gpx doesn't have. */
  trailIds: string[];
  /** The junctions at its ends. */
  from: number;
  to: number;
  /** Metres. */
  length: number;
  /** How long it takes to walk, with the usual stops: along it, and the other way. */
  seconds: [number, number];
  steep: [start: number, end: number, isVerySteep: 0 | 1, isDrop: 0 | 1][];
  /** Metres above sea level, evenly spaced. */
  heights: number[];
  /** [longitude, latitude] */
  coordinates: [number, number][];
}

/** Somewhere that routes start, and that "Way back" can go to. */
export interface Place {
  id: string;
  name: string;
  isClubhouse: boolean;
  junction: number;
}

export type RouteLevel = 'easier' | 'moderate' | 'hard';

/** A suggested route. Picked and written by hand in data/routes.json. */
export interface SuggestedRoute {
  id: string;
  name: string;
  placeId: string;
  description: string;
  /** Out and home along the same trails, rather than a loop. */
  isThereAndBack: boolean;
  level: RouteLevel;
  /** Metres. */
  climb: number;
  descent: number;
  steps: Step[];
}

const network = trailNetworkJson as unknown as {
  places: Place[];
  stretches: Stretch[];
  routes: SuggestedRoute[];
};

export const { places, stretches, routes } = network;

export const getPlace = (id: string): Place => places.find((place) => place.id === id)!;
export const getSuggestedRoute = (id: string) => routes.find((route) => route.id === id) ?? null;

export const getStart = ([stretch, direction]: Step) =>
  direction === 1 ? stretches[stretch]!.from : stretches[stretch]!.to;
export const getEnd = ([stretch, direction]: Step) =>
  direction === 1 ? stretches[stretch]!.to : stretches[stretch]!.from;

const exits = new Map<number, Step[]>();
stretches.forEach((_, stretch) => {
  for (const direction of [1, -1] as const) {
    const step: Step = [stretch, direction];
    const junction = getStart(step);
    exits.set(junction, [...(exits.get(junction) ?? []), step]);
  }
});

/** The ways on from a junction. */
export const getExits = (junction: number): Step[] => exits.get(junction) ?? [];

/** Paths between trails are named after where they go, which reads oddly in "Left onto To River". */
export function getWalkingName(trailId: string | null): string {
  const name = trailId && getTrail(trailId)?.trailName;
  if (!name) return 'Clubhouse path';
  return name.startsWith('To ') ? `${name.slice(3)} path` : name;
}

/** A point on the network, in metres along a stretch. */
export interface Spot {
  stretch: number;
  along: number;
}

/** The stretches that can be reached from the places. The Georgian Trail doesn't join the others. */
const connected = (() => {
  const reached = new Set(places.map(({ junction }) => junction));
  const queue = [...reached];
  for (let junction = queue.pop(); junction !== undefined; junction = queue.pop()) {
    for (const step of getExits(junction)) {
      if (reached.has(getEnd(step))) continue;
      reached.add(getEnd(step));
      queue.push(getEnd(step));
    }
  }
  return stretches.flatMap(({ from }, stretch) => (reached.has(from) ? [stretch] : []));
})();

/** The nearest point between two others, as a fraction of the way, and how far off it is in metres. */
export function projectOnto(point: LatLng, a: LatLng, b: LatLng) {
  const lonScale = Math.cos(toRadians(point.latitude));
  const ax = (a.longitude - point.longitude) * lonScale;
  const ay = a.latitude - point.latitude;
  const dx = (b.longitude - a.longitude) * lonScale;
  const dy = b.latitude - a.latitude;
  const lengthSquared = dx * dx + dy * dy;
  const fraction =
    lengthSquared > 0 ? Math.min(1, Math.max(0, -(ax * dx + ay * dy) / lengthSquared)) : 0;
  const offset = Math.hypot(ax + fraction * dx, ay + fraction * dy) * METERS_PER_DEGREE;
  return { fraction, offset };
}

export type DistancePoint = LatLng & { distance: number };

function measurePoints({ coordinates, length }: Stretch): DistancePoint[] {
  const lonScale = Math.cos(toRadians(coordinates[0]![1]));
  let total = 0;
  const points = coordinates.map(([longitude, latitude], i) => {
    const previous = coordinates[i - 1];
    if (previous) {
      total += Math.hypot((longitude - previous[0]) * lonScale, latitude - previous[1]);
    }
    return { longitude, latitude, distance: total };
  });
  return points.map((point) => ({ ...point, distance: (point.distance / (total || 1)) * length }));
}

const measured: readonly DistancePoint[][] = stretches.map(measurePoints);

/** Points along a stretch, with their distance from its start scaled to its measured length. */
export const getStretchPoints = (stretch: number): readonly DistancePoint[] => measured[stretch]!;

/** A circle around each stretch, for skipping the ones that are too far away to matter. */
const circles = connected.map((stretch) => {
  const points = getStretchPoints(stretch);
  const center = points[Math.floor(points.length / 2)]!;
  return {
    stretch,
    points,
    center,
    radius: Math.max(...points.map((point) => distanceBetween(center, point))),
  };
});

/** The nearest place on the trails and how far off it is, or null if none is near enough. */
export function findSpot(
  position: LatLng,
  maxOffset = Infinity
): (Spot & { offset: number }) | null {
  let best: (Spot & { offset: number }) | null = null;
  const byDistance = circles
    .map((circle) => ({
      ...circle,
      atLeast: distanceBetween(position, circle.center) - circle.radius,
    }))
    .sort((a, b) => a.atLeast - b.atLeast);
  for (const { stretch, points, atLeast } of byDistance) {
    if (atLeast > Math.min(maxOffset, best?.offset ?? Infinity) + 1) break;
    for (let i = 1; i < points.length; i++) {
      const [a, b] = [points[i - 1]!, points[i]!];
      const { fraction, offset } = projectOnto(position, a, b);
      if (offset > maxOffset || (best && offset >= best.offset)) continue;
      best = { stretch, along: a.distance + (b.distance - a.distance) * fraction, offset };
    }
  }
  return best;
}

export function getSpotAt(junction: number): Spot {
  const [step] = getExits(junction);
  const [stretch, direction] = step!;
  return { stretch, along: direction === 1 ? 0 : stretches[stretch]!.length };
}
