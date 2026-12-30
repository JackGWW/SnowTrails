import type { LatLng } from '../types';
import { bearingBetween } from './geo';
import {
  getStretchPoints,
  stretches,
  type Direction,
  type DistancePoint,
  type Step,
} from './trailNetwork';

/** Pieces of trail shorter than this aren't worth a mention. */
const MIN_SECTION_METERS = 60;

/** Along (part of) one stretch. Distances are in metres from the start of the walk. */
export interface WalkPart {
  stretch: number;
  direction: Direction;
  /** Null on a path that Trails.gpx doesn't have. */
  trailId: string | null;
  start: number;
  end: number;
  seconds: number;
}

export interface SteepPart {
  start: number;
  end: number;
  isVerySteep: boolean;
  isDrop: boolean;
}

/** A way along the trails, from one end to the other. */
export interface Walk {
  parts: WalkPart[];
  points: DistancePoint[];
  heights: { distance: number; height: number }[];
  steep: SteepPart[];
  /** Metres. */
  length: number;
  seconds: number;
}

export const reverseSteps = (steps: Step[]): Step[] =>
  steps.map(([stretch, direction]) => [stretch, direction === 1 ? -1 : 1] as const).reverse();

function interpolateBetween<T extends { distance: number }>(
  points: T[],
  distance: number,
  mix: (a: T, b: T, fraction: number) => T
): T {
  const next = points.findIndex((point) => point.distance >= distance);
  if (next === 0) return points[0]!;
  if (next === -1) return points.at(-1)!;
  const [a, b] = [points[next - 1]!, points[next]!];
  return mix(a, b, (distance - a.distance) / (b.distance - a.distance));
}

/** Part of a line, with its ends worked out from the points around them. */
function cut<T extends { distance: number }>(
  points: T[],
  start: number,
  end: number,
  mix: (a: T, b: T, fraction: number) => T
): T[] {
  return [
    interpolateBetween(points, start, mix),
    ...points.filter(({ distance }) => distance > start && distance < end),
    interpolateBetween(points, end, mix),
  ];
}

const mixPoints = (a: DistancePoint, b: DistancePoint, fraction: number): DistancePoint => ({
  latitude: a.latitude + (b.latitude - a.latitude) * fraction,
  longitude: a.longitude + (b.longitude - a.longitude) * fraction,
  distance: a.distance + (b.distance - a.distance) * fraction,
});

type HeightPoint = Walk['heights'][number];
const mixHeights = (a: HeightPoint, b: HeightPoint, fraction: number): HeightPoint => ({
  height: a.height + (b.height - a.height) * fraction,
  distance: a.distance + (b.distance - a.distance) * fraction,
});

/** Where trails share a path, stay on the one that the walk is already on, or is about to be on. */
function pickTrail(steps: Step[], i: number, previous: string | null): string | null {
  const options = stretches[steps[i]![0]]!.trailIds;
  if (previous && options.includes(previous)) return previous;
  const next = steps[i + 1] ? stretches[steps[i + 1]![0]]!.trailIds : [];
  return options.find((id) => next.includes(id)) ?? options[0] ?? null;
}

/**
 * Joins stretches into one walk. It can start and end part of the way along the first and the last,
 * in metres walked along each.
 */
export function buildWalk(steps: Step[], startAlong = 0, endAlong = Infinity): Walk {
  const walk: Walk = { parts: [], points: [], heights: [], steep: [], length: 0, seconds: 0 };

  steps.forEach(([number, direction], i) => {
    const stretch = stretches[number]!;
    const from = i === 0 ? startAlong : 0;
    const to = i === steps.length - 1 ? Math.min(endAlong, stretch.length) : stretch.length;
    const isForward = direction === 1;
    /** From metres along the stretch as it is stored to metres along the walk. */
    const place = (along: number) =>
      walk.length + (isForward ? along : stretch.length - along) - from;
    const orient = <T extends { distance: number }>(points: readonly T[]): T[] => {
      const placed = points.map((point) => ({ ...point, distance: place(point.distance) }));
      return isForward ? placed : placed.reverse();
    };
    const [start, end] = [walk.length, walk.length + to - from];

    const points = cut(orient(getStretchPoints(number)), start, end, mixPoints);
    const heights = stretch.heights.map((height, n) => ({
      height,
      distance: (stretch.length * n) / (stretch.heights.length - 1),
    }));
    walk.points.push(...points.slice(i === 0 ? 0 : 1));
    walk.heights.push(...cut(orient(heights), start, end, mixHeights).slice(i === 0 ? 0 : 1));

    const steep = isForward ? stretch.steep : [...stretch.steep].reverse();
    for (const [a, b, isVerySteep, isDrop] of steep) {
      const part = {
        start: Math.max(start, Math.min(place(a), place(b))),
        end: Math.min(end, Math.max(place(a), place(b))),
        isVerySteep: isVerySteep === 1,
        isDrop: (isDrop === 1) === isForward,
      };
      if (part.end <= part.start) continue;
      const last = walk.steep.at(-1);
      const isSame = last?.isVerySteep === part.isVerySteep && last.isDrop === part.isDrop;
      if (last && isSame && part.start - last.end < 5) last.end = part.end;
      else walk.steep.push(part);
    }

    const seconds = (stretch.seconds[isForward ? 0 : 1] * (to - from)) / (stretch.length || 1);
    const trailId = pickTrail(steps, i, walk.parts.at(-1)?.trailId ?? null);
    walk.parts.push({ stretch: number, direction, trailId, start, end, seconds });
    walk.length = end;
    walk.seconds += seconds;
  });
  return walk;
}

export const getPointAt = (walk: Walk, distance: number): LatLng =>
  interpolateBetween(walk.points, distance, mixPoints);

export const getHeightAt = (walk: Walk, distance: number): number =>
  interpolateBetween(walk.heights, distance, mixHeights).height;

export const getPartAt = ({ parts }: Walk, distance: number): WalkPart =>
  parts.find(({ end }) => end > distance) ?? parts.at(-1)!;

/** The line between two distances along a walk. */
export const getLine = (walk: Walk, start = 0, end = walk.length): LatLng[] =>
  cut(walk.points, start, end, mixPoints);

/** Heights evenly spaced along a walk, for a chart. */
export const getWalkHeights = (walk: Walk, count = 80): number[] =>
  Array.from({ length: count }, (_, i) => getHeightAt(walk, (walk.length * i) / (count - 1)));

/** Compass bearing of the walk around a point, ignoring small wiggles. */
export function getBearingAt(walk: Walk, distance: number, reach = 14): number {
  const start = Math.max(0, Math.min(distance - reach, walk.length - 2 * reach));
  return bearingBetween(
    getPointAt(walk, start),
    getPointAt(walk, Math.min(walk.length, start + 2 * reach))
  );
}

export function getSecondsLeft(walk: Walk, distance: number): number {
  return walk.parts.reduce((total, { start, end, seconds }) => {
    const left = (end - Math.max(start, distance)) / (end - start || 1);
    return total + seconds * Math.max(0, left);
  }, 0);
}

export interface TrailSection {
  trailId: string | null;
  start: number;
  end: number;
}

/** The trails of a walk in order, for drawing it in their colours. */
export function getTrailSections(walk: Walk): TrailSection[] {
  const sections: TrailSection[] = [];
  for (const { trailId, start, end } of walk.parts) {
    const last = sections.at(-1);
    if (last?.trailId === trailId) last.end = end;
    else sections.push({ trailId, start, end });
  }
  return sections;
}

export interface LineSection extends TrailSection {
  /** Whether the walk goes along here before that as well, so that it is on the map already. */
  isRepeat: boolean;
}

/** What is left of a walk after `from`, for the map. Arrows only make sense where it isn't a repeat. */
export function getLineSections(walk: Walk, from: number): LineSection[] {
  const sections: LineSection[] = [];
  const seen = new Set<number>();
  for (const { stretch, trailId, start, end } of walk.parts) {
    if (end - from < 1) continue;
    const isRepeat = seen.has(stretch);
    seen.add(stretch);
    const last = sections.at(-1);
    if (last?.trailId === trailId && last.isRepeat === isRepeat) last.end = end;
    else sections.push({ trailId, isRepeat, start: Math.max(start, from), end });
  }
  return sections;
}

/** The trails of a walk in order, for listing them. Bits too short to notice join their neighbour. */
export function getMainSections(walk: Walk): TrailSection[] {
  const sections: TrailSection[] = [];
  for (const section of getTrailSections(walk)) {
    const last = sections.at(-1);
    const isShort = section.end - section.start < MIN_SECTION_METERS;
    if (last && (isShort || last.trailId === section.trailId)) last.end = section.end;
    else if (last && last.end - last.start < MIN_SECTION_METERS) {
      Object.assign(last, { trailId: section.trailId, end: section.end });
      const before = sections.at(-2);
      if (before?.trailId === last.trailId) {
        before!.end = last.end;
        sections.pop();
      }
    } else sections.push({ ...section });
  }
  return sections;
}

/** Metres of steep ground between two distances along a walk. */
export function getSteepLength(
  walk: Walk,
  { isVerySteep, isDrop, start = 0 }: {
    isVerySteep: boolean;
    isDrop?: boolean;
    start?: number;
  }
): number {
  return walk.steep
    .filter((part) => part.isVerySteep === isVerySteep)
    .filter((part) => isDrop === undefined || part.isDrop === isDrop)
    .reduce(
      (total, part) =>
        total + Math.max(0, part.end - Math.max(start, part.start)),
      0
    );
}

/** Of the whole way. Anything narrower looks like a stray line on a chart. */
const MIN_STEEP_FRACTION = 0.015;

/** The steep parts that are long enough to show on a chart, as fractions of the way. */
export const getSteepFractions = ({ steep, length }: Walk): SteepPart[] =>
  steep
    .map((part) => ({ ...part, start: part.start / length, end: part.end / length }))
    .filter(({ start, end }) => end - start >= MIN_STEEP_FRACTION);
