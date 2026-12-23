import type { Coordinate, LocationSample } from '../types';
import type { TerrainLookup } from './TerrainModel';

/**
 * Turns positions and noisy phone altitudes into a height profile and total climb.
 *
 * Phone altitude wanders by several metres over seconds to minutes, so adding up its rises
 * roughly doubles the real climb. Two things fix that:
 *  1. Height comes from surveyed terrain under the (smoothed) position wherever we have it. Phone
 *     altitude is only the fallback, shifted to line up with the terrain it was last compared to.
 *  2. A climb counts only once it exceeds a threshold, measured from the last low point, and ends
 *     only when height drops by the same threshold. Wobble in between adds nothing.
 *
 * Settings were chosen with `node evals/tracking/run.mjs`; re-run it when changing them.
 */
const CONFIG = {
  // Phones measure from the GPS ellipsoid, and maps from sea level. This is phone minus map height
  // around the park, used until there is terrain to compare with. It changes slowly with distance.
  defaultPhoneOffsetMeters: -36,
  terrain: { smoothingSeconds: 10, minClimbMeters: 2.5 },
  phone: { smoothingSeconds: 20, minClimbMeters: 5 },
  offsetSmoothingSeconds: 60, // how fast the phone-vs-terrain offset adapts
  maxVerticalAccuracyMeters: 25,
};

type AltitudeSample = Pick<
  LocationSample,
  'latitude' | 'longitude' | 'altitude' | 'verticalAccuracy' | 'timestamp'
>;

/** Share of the way to move towards a new value after this long. */
const blend = (seconds: number, timeConstant: number) => 1 - Math.exp(-seconds / timeConstant);

function usablePhoneAltitude({
  altitude,
  verticalAccuracy,
}: Pick<AltitudeSample, 'altitude' | 'verticalAccuracy'>): number | null {
  if (altitude === null) return null;
  if (verticalAccuracy === null) return altitude;
  // iOS reports zero or negative accuracy when the altitude is invalid.
  if (verticalAccuracy <= 0) return null;
  return verticalAccuracy > CONFIG.maxVerticalAccuracyMeters ? null : altitude;
}

export class ElevationTracker {
  private readonly terrainHeightAt: TerrainLookup;
  /** Smoothed height. */
  private height: number | null = null;
  /** Start of the current climb, or the lowest point since the last one ended. */
  private low = 0;
  /** Top of the current climb. */
  private high = 0;
  private isClimbing = false;
  private finishedGain = 0;
  /** Phone altitude minus terrain height. */
  private phoneOffset: number | null = null;
  private source: 'terrain' | 'phone' | null = null;
  private lastTimestamp: number | null = null;

  /** `lastPoint` is the end of a route recorded before the app was restarted. */
  constructor(terrainHeightAt: TerrainLookup = () => null, lastPoint: Coordinate | null = null) {
    this.terrainHeightAt = terrainHeightAt;
    // Without a raw altitude we can't tell whether the height came from the phone or the terrain.
    if (lastPoint?.altitude == null || lastPoint.rawAltitude === null) return;
    const phone = usablePhoneAltitude({ ...lastPoint, altitude: lastPoint.rawAltitude });
    this.height = this.low = this.high = lastPoint.altitude;
    this.phoneOffset = phone === null ? null : phone - lastPoint.altitude;
    this.source =
      terrainHeightAt(lastPoint.latitude, lastPoint.longitude) === null ? 'phone' : 'terrain';
    this.lastTimestamp = lastPoint.timestamp;
  }

  /** Returns the current height and the total climb so far. */
  add(sample: AltitudeSample): { height: number | null; gain: number } {
    const seconds =
      this.lastTimestamp === null
        ? 0
        : Math.max(0, (sample.timestamp - this.lastTimestamp) / 1000);
    const terrain = this.terrainHeightAt(sample.latitude, sample.longitude);
    const phone = usablePhoneAltitude(sample);

    // Leaving terrain with no offset known: line the phone up with the height we have.
    if (terrain === null && phone !== null && this.source === 'terrain' && this.height !== null) {
      this.phoneOffset ??= phone - this.height;
    }
    const offset = this.phoneOffset ?? CONFIG.defaultPhoneOffsetMeters;
    const phoneHeight = phone === null ? null : phone - offset;
    const measured = terrain ?? phoneHeight;
    if (measured === null) return { height: this.height, gain: this.gain };

    if (terrain !== null) {
      if (this.source === 'phone' && this.height !== null) {
        // Back on surveyed ground: the step between the two sources is not a climb. Without a
        // phone reading right now, measure it from the last height.
        const step = terrain - (phoneHeight ?? this.height);
        this.height += step;
        this.low += step;
        this.high += step;
        this.phoneOffset = null;
      }
      if (phone !== null) {
        const newOffset = phone - terrain;
        this.phoneOffset ??= newOffset;
        this.phoneOffset +=
          (newOffset - this.phoneOffset) * blend(seconds, CONFIG.offsetSmoothingSeconds);
      }
    }
    this.source = terrain !== null ? 'terrain' : 'phone';
    this.lastTimestamp = sample.timestamp;

    const { smoothingSeconds, minClimbMeters } = CONFIG[this.source];
    if (this.height === null) {
      this.height = this.low = this.high = measured;
    } else {
      this.height += (measured - this.height) * blend(seconds, smoothingSeconds);
    }
    this.countClimb(this.height, minClimbMeters);
    return { height: this.height, gain: this.gain };
  }

  private countClimb(height: number, minClimbMeters: number) {
    if (this.isClimbing) {
      this.high = Math.max(this.high, height);
      if (this.high - height >= minClimbMeters) {
        this.finishedGain += this.high - this.low;
        this.isClimbing = false;
        this.low = height;
      }
    } else {
      this.low = Math.min(this.low, height);
      if (height - this.low >= minClimbMeters) {
        this.isClimbing = true;
        this.high = height;
      }
    }
  }

  private get gain() {
    return this.finishedGain + (this.isClimbing ? this.high - this.low : 0);
  }
}
