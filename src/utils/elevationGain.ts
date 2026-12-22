import type { LocationSample } from '../types';

const DEFAULTS = {
  minCommitMeters: 3,
  maxVerticalAccuracyMeters: 15,
};

type AltitudeSample = Pick<LocationSample, 'altitude' | 'verticalAccuracy' | 'accuracy'>;

export interface ElevationGainAccumulator {
  /** Returns the metres of gain to add to the total for this step, often 0. */
  add(prev: AltitudeSample, curr: AltitudeSample): number;
}

/** Accumulates small positive altitude deltas and commits them in chunks. */
export function createElevationGainAccumulator(
  config: Partial<typeof DEFAULTS> = {}
): ElevationGainAccumulator {
  const { minCommitMeters, maxVerticalAccuracyMeters } = { ...DEFAULTS, ...config };
  let pendingGainMeters = 0;

  return {
    add(prev, curr) {
      if (prev.altitude == null || curr.altitude == null) return 0;

      const verticalAccuracy = curr.verticalAccuracy ?? curr.accuracy;
      if (verticalAccuracy != null && verticalAccuracy > maxVerticalAccuracyMeters) return 0;

      const diff = curr.altitude - prev.altitude;
      if (diff <= 0) return 0;

      pendingGainMeters += diff;
      if (pendingGainMeters < minCommitMeters) return 0;

      const committed = pendingGainMeters;
      pendingGainMeters = 0;
      return committed;
    },
  };
}
