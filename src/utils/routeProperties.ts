import type { RecordingStats } from '../types';

export type RouteProperties = {
  distance_m: number;
  elevation_gain_m: number;
  duration_s: number;
};

/** Describes a route in an event. Rounded, because the exact numbers are only noise in a chart. */
export function toRouteProperties(stats: RecordingStats): RouteProperties {
  return {
    distance_m: Math.round(stats.distance),
    elevation_gain_m: Math.round(stats.elevationGain),
    duration_s: Math.round(stats.elapsedTime),
  };
}
