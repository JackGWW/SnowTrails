import type { Coordinate, LatLng, TimedPosition } from '../types';
import { distanceBetween, toRadians } from './geo';

/** Keeps a flat walk looking flat instead of stretching every bump to the full height. */
const MIN_PROFILE_RANGE_METERS = 40;
/** About a pixel of a small chart or thumbnail per point is all that can be seen. */
const PROFILE_POINTS = 60;

/** A stretch longer than both of these wasn't recorded: nobody knows which way the user went. */
const GAP_MS = 30_000;
const GAP_METERS = 30;

type Point = [x: number, y: number];

const toPath = (points: Point[]) =>
  `M${points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join(' L')}`;

/** Splits a route into the stretches that were recorded and the gaps between them. */
export function splitAtGaps<T extends TimedPosition>(
  route: T[]
): { recorded: T[][]; gaps: [T, T][] } {
  const recorded: T[][] = [];
  const gaps: [T, T][] = [];
  let previous: T | null = null;
  for (const point of route) {
    const isGap =
      previous !== null &&
      point.timestamp - previous.timestamp > GAP_MS &&
      distanceBetween(previous, point) > GAP_METERS;
    if (previous && isGap) gaps.push([previous, point]);
    if (!previous || isGap) recorded.push([]);
    recorded.at(-1)!.push(point);
    previous = point;
  }
  return { recorded, gaps };
}

/** An SVG path for each part of a route, centred in a square, with `heading` pointing up. */
export function getRoutePaths(
  parts: LatLng[][],
  size: number,
  padding: number,
  heading: number
): string[] | null {
  const route = parts.flat();
  const origin = route[0];
  if (!origin || route.length < 2) return null;

  const angle = toRadians(heading);
  const lonScale = Math.cos(toRadians(origin.latitude));
  const turn = ({ latitude, longitude }: LatLng): Point => {
    const east = (longitude - origin.longitude) * lonScale;
    const north = latitude - origin.latitude;
    return [
      east * Math.cos(angle) - north * Math.sin(angle),
      -(east * Math.sin(angle) + north * Math.cos(angle)),
    ];
  };
  const points = route.map(turn);

  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  const [minX, maxX, minY, maxY] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const span = Math.max(maxX - minX, maxY - minY);
  if (span === 0) return null;

  const scale = (size - padding * 2) / span;
  return parts.map((part) =>
    toPath(
      part
        .map(turn)
        .map(([x, y]) => [
          (x - (minX + maxX) / 2) * scale + size / 2,
          (y - (minY + maxY) / 2) * scale + size / 2,
        ])
    )
  );
}

/** An SVG path for a route, centred in a square, with `heading` pointing up. */
export const getRoutePath = (
  route: LatLng[],
  ...args: [size: number, padding: number, heading: number]
): string | null => getRoutePaths([route], ...args)?.[0] ?? null;

/** Evenly spaced heights as points on a chart, filling the given area. */
function getProfilePoints(
  heights: number[],
  width: number,
  height: number,
  strokeWidth: number
): Point[] {
  const lowest = Math.min(...heights);
  const range = Math.max(Math.max(...heights) - lowest, MIN_PROFILE_RANGE_METERS);
  const usableHeight = height - strokeWidth * 2;
  return heights.map((value, i) => [
    (i * width) / (heights.length - 1),
    height - strokeWidth - ((value - lowest) / range) * usableHeight,
  ]);
}

/** An SVG path for evenly spaced heights, filling the given area. */
export const getProfilePath = (...args: Parameters<typeof getProfilePoints>) =>
  toPath(getProfilePoints(...args));

/** The highest that path gets between two places across the chart, as a distance from the top. */
export function getProfileTop(
  left: number,
  right: number,
  ...args: Parameters<typeof getProfilePoints>
): number {
  const points = getProfilePoints(...args);
  const last = points.length - 1;
  const width = points[last]![0];
  const heightAt = (x: number) => {
    const index = Math.min(1, Math.max(0, x / width)) * last;
    const [, y1] = points[Math.floor(index)]!;
    const [, y2] = points[Math.ceil(index)]!;
    return y1 + (y2 - y1) * (index % 1);
  };
  const between = points.filter(([x]) => x > left && x < right).map(([, y]) => y);
  return Math.min(heightAt(left), heightAt(right), ...between);
}

/** The part of a route that getHeights covers: from the first height that was recorded to the last. */
export const trimToHeights = (coordinates: Coordinate[]): Coordinate[] =>
  coordinates.slice(
    Math.max(0, coordinates.findIndex(({ altitude }) => altitude !== null)),
    coordinates.findLastIndex(({ altitude }) => altitude !== null) + 1
  );

/** The height at a fraction of the way along evenly spaced heights. */
export function getHeightAt(heights: number[], fraction: number): number {
  const index = fraction * (heights.length - 1);
  const [a, b] = [heights[Math.floor(index)]!, heights[Math.ceil(index)]!];
  return a + (b - a) * (index % 1);
}

/** Heights evenly spaced along a route. Null if the phone didn't record enough of them. */
export function getHeights(coordinates: Coordinate[], count = PROFILE_POINTS): number[] | null {
  const points: { distance: number; height: number }[] = [];
  let distance = 0;
  let previous: Coordinate | null = null;
  for (const point of coordinates) {
    if (previous) distance += distanceBetween(previous, point);
    previous = point;
    if (point.altitude !== null) points.push({ distance, height: point.altitude });
  }

  const first = points[0];
  const last = points[points.length - 1];
  if (!first || !last || last.distance === first.distance) return null;

  const heights: number[] = [];
  let i = 0;
  for (let n = 0; n < count; n++) {
    const target = first.distance + ((last.distance - first.distance) * n) / (count - 1);
    while (i < points.length - 2 && points[i + 1]!.distance < target) i++;
    const start = points[i]!;
    const end = points[i + 1]!;
    const step = end.distance - start.distance;
    const t = step > 0 ? Math.min(1, (target - start.distance) / step) : 0;
    heights.push(start.height + (end.height - start.height) * t);
  }
  return heights;
}
