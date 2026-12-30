import type { RouteLevel } from './trailNetwork';
import { getSteepLength, type Walk } from './walk';

const MIN_MENTIONED_METERS = 15;

const roundTo5 = (value: number) => Math.max(5, Math.round(value / 5) * 5);

/** A walking time is an estimate, so it is always to the nearest five minutes. */
export const getWalkingMinutes = (seconds: number): number => roundTo5(seconds / 60);

/** "25min" or "1h 20min". */
export function formatWalkingTime(seconds: number): string {
  const total = getWalkingMinutes(seconds);
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) return `${minutes}min`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}min`;
}

/** Metres to the nearest ten, or kilometres: "340m" or "1.3km". */
export const formatWalkingDistance = (meters: number): string =>
  meters < 995 ? `${Math.max(10, Math.round(meters / 10) * 10)}m` : formatKilometers(meters);

export const formatKilometers = (meters: number): string => `${(meters / 1000).toFixed(1)}km`;

/** Heights and steep parts, to the nearest five metres. */
export const formatMeters = (meters: number): string => `${roundTo5(meters)}m`;

/** When they'll be back, to five minutes: "3:25". */
export function formatArrival(timestamp: number): string {
  const step = 5 * 60_000;
  const date = new Date(Math.round(timestamp / step) * step);
  return `${date.getHours() % 12 || 12}:${date.getMinutes().toString().padStart(2, '0')}`;
}

/** The steepest thing about the rest of a walk. */
export function describeSteepness(walk: Walk, start = 0): string {
  const verySteep = getSteepLength(walk, { isVerySteep: true, start });
  if (verySteep >= MIN_MENTIONED_METERS) {
    const share = getSteepLength(walk, { isVerySteep: true, isDrop: true, start }) / verySteep;
    const way = share > 0.85 ? ', downhill' : share < 0.15 ? ', uphill' : '';
    return `Very steep for ${formatMeters(verySteep)}${way}`;
  }
  const steep = getSteepLength(walk, { isVerySteep: false, start });
  return steep >= MIN_MENTIONED_METERS ? `Steep for ${formatMeters(steep)}` : 'Nothing steep';
}

/** "Express Up, Switchback Down" the other way round is "Switchback Up, Express Down". */
export function getReversedName(name: string): string {
  const [, up, down] = name.match(/^(.+) Up, (.+) Down$/) ?? [];
  return up && down ? `${down} Up, ${up} Down` : name;
}

export const LEVEL_NAMES: Record<RouteLevel, string> = {
  easier: 'Easier',
  moderate: 'Moderate',
  hard: 'Hard',
};
