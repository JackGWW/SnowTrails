import type { Coordinate, LocationSample } from '../types';
import { bearingBetween, distanceBetween, METERS_PER_DEGREE, toRadians } from '../utils/geo';

const DEFAULT_CONFIG = {
  maxAccuracyMeters: 25, // Reject points with accuracy worse than this
  maxRealisticSpeedMs: 12, // ~43 km/h - reject if implied speed exceeds this
  // After a gap, one bad fix can be far away and still imply a possible speed. So a jump faster than
  // a hiker needs good accuracy, or later fixes from the same place.
  gapSeconds: 10,
  maxSpeedAcrossGapMs: 3,
  jumpConfirmationMs: 10000,
  coldStartAccuracyThreshold: 12, // Consider GPS "locked" at this accuracy
  coldStartMaxWaitMs: 30000, // Start anyway after this long, e.g. under dense canopy
  // Position smoothing (constant-velocity Kalman filter)
  velocityNoise: 0.05, // m²/s³ - how readily walking speed and direction change
  defaultAccuracyMeters: 5, // When the phone reports none
  maxPredictionGapSeconds: 60, // After a longer gap, start again from the new position
  // Which points become part of the drawn route
  minProgressMeters: 3,
  switchbackHeadingChange: 22,
  minSwitchbackDistance: 1.5,
  staleLocationMs: 8000,
};

export type GPSFilterConfig = typeof DEFAULT_CONFIG;

export interface FilterResult {
  /** Where to draw the user now. */
  displayCoordinate: Coordinate | null;
  /** The smoothed sample, or null if it was rejected or the GPS has not settled yet. */
  acceptedCoordinate: Coordinate | null;
  /** Whether it adds enough shape to be worth storing in the route. */
  isRoutePoint: boolean;
}

/** Estimated position and speed, in metres from `origin`. East and north share their variances. */
interface Motion {
  origin: LocationSample;
  metersPerLon: number;
  east: number;
  north: number;
  eastSpeed: number;
  northSpeed: number;
  positionVar: number;
  covariance: number;
  speedVar: number;
  timestamp: number;
}

const headingDelta = (a: number | null, b: number | null) => {
  if (a === null || b === null) return 0;
  const delta = Math.abs(a - b);
  return delta > 180 ? 360 - delta : delta;
};

/** Rejects bad GPS samples, smooths the rest and picks the points that make up the route. */
export class GPSFilter {
  private readonly config: GPSFilterConfig;
  private lastRoutePoint: Coordinate | null = null;
  private lastDisplay: Coordinate | null = null;
  private lastSample: LocationSample | null = null;
  private motion: Motion | null = null;
  /** The first and latest fixes from a place that is suspiciously far away. */
  private jump: { first: LocationSample; latest: LocationSample } | null = null;
  /** Whether good accuracy has been seen since the last reset. */
  private gpsLocked = false;
  private waitingSince: number | null = null;

  constructor(config: Partial<GPSFilterConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /** Starts over, continuing from `anchor` if the route already has points. */
  reset(anchor: Coordinate | null = null) {
    this.lastRoutePoint = anchor;
    this.lastDisplay = anchor;
    this.lastSample = anchor;
    this.motion = null;
    this.jump = null;
    this.gpsLocked = false;
    this.waitingSince = null;
  }

  processSample(sample: LocationSample): FilterResult {
    const { accuracy } = sample;
    // iOS marks an invalid position with a negative accuracy.
    const isAccurate =
      accuracy === null || (accuracy >= 0 && accuracy <= this.config.maxAccuracyMeters);
    if (!isAccurate || !this.isPlausible(sample)) {
      return { displayCoordinate: this.lastDisplay, acceptedCoordinate: null, isRoutePoint: false };
    }

    this.lastSample = sample;
    this.updateLock(sample);
    const position = this.smoothPosition(sample);
    const heading = this.lastRoutePoint ? bearingBetween(this.lastRoutePoint, position) : null;
    const smoothed: Coordinate = {
      ...sample,
      ...position,
      heading,
      rawAltitude: sample.altitude,
    };
    this.lastDisplay = smoothed;
    if (!this.gpsLocked) {
      return { displayCoordinate: smoothed, acceptedCoordinate: null, isRoutePoint: false };
    }

    const isRoutePoint = this.addsToRoute(smoothed);
    if (isRoutePoint) this.lastRoutePoint = smoothed;
    return { displayCoordinate: smoothed, acceptedCoordinate: smoothed, isRoutePoint };
  }

  private isPrecise({ accuracy }: LocationSample): boolean {
    return accuracy === null || accuracy <= this.config.coldStartAccuracyThreshold;
  }

  /** Early fixes can be far off, so wait for good accuracy, but not forever. */
  private updateLock(sample: LocationSample) {
    if (this.gpsLocked) return;
    const { timestamp } = sample;
    this.waitingSince ??= timestamp;
    this.gpsLocked =
      this.isPrecise(sample) ||
      timestamp - this.waitingSince >= this.config.coldStartMaxWaitMs;
    // Drop the poor early fixes from the smoothed position.
    if (this.gpsLocked) this.motion = null;
  }

  /** False for out-of-order samples, and for jumps no hiker could make once the GPS has settled. */
  private isPlausible(sample: LocationSample): boolean {
    if (!this.lastSample) return true;
    const seconds = (sample.timestamp - this.lastSample.timestamp) / 1000;
    if (seconds <= 0) return false;
    if (!this.gpsLocked) return true;
    const { maxRealisticSpeedMs, gapSeconds, maxSpeedAcrossGapMs } = this.config;
    const speed = distanceBetween(this.lastSample, sample) / seconds;
    if (speed > maxRealisticSpeedMs) return false;
    if (seconds > gapSeconds && speed > maxSpeedAcrossGapMs && !this.isPrecise(sample)) {
      return this.confirmsJump(sample);
    }
    this.jump = null;
    return true;
  }

  /** Whether fixes have kept coming from the place this one jumped to. */
  private confirmsJump(sample: LocationSample): boolean {
    const { maxRealisticSpeedMs, gapSeconds, jumpConfirmationMs } = this.config;
    const { first, latest } = this.jump ?? { first: sample, latest: sample };
    const seconds = (sample.timestamp - latest.timestamp) / 1000;
    const isFollowUp =
      seconds <= gapSeconds && distanceBetween(latest, sample) <= maxRealisticSpeedMs * seconds;
    this.jump = { first: isFollowUp ? first : sample, latest: sample };
    if (sample.timestamp - this.jump.first.timestamp < jumpConfirmationMs) return false;
    this.jump = null;
    this.motion = null;
    return true;
  }

  /** Kalman filter: weighs each fix by its accuracy against where the walker was heading. */
  private smoothPosition(sample: LocationSample): Pick<Coordinate, 'latitude' | 'longitude'> {
    const { velocityNoise: q, maxPredictionGapSeconds, defaultAccuracyMeters } = this.config;
    const { latitude, longitude, timestamp } = sample;
    const variance = Math.max(1, sample.accuracy ?? defaultAccuracyMeters) ** 2;
    const m = this.motion;
    const seconds = m ? (timestamp - m.timestamp) / 1000 : 0;

    if (!m || seconds > maxPredictionGapSeconds) {
      this.motion = {
        origin: sample,
        metersPerLon: METERS_PER_DEGREE * Math.cos(toRadians(latitude)),
        east: 0,
        north: 0,
        eastSpeed: 0,
        northSpeed: 0,
        positionVar: variance,
        covariance: 0,
        speedVar: 1,
        timestamp,
      };
      return { latitude, longitude };
    }

    m.timestamp = timestamp;
    m.east += m.eastSpeed * seconds;
    m.north += m.northSpeed * seconds;
    m.positionVar +=
      2 * seconds * m.covariance + seconds ** 2 * m.speedVar + (q * seconds ** 3) / 3;
    m.covariance += seconds * m.speedVar + (q * seconds ** 2) / 2;
    m.speedVar += q * seconds;

    const eastError = (longitude - m.origin.longitude) * m.metersPerLon - m.east;
    const northError = (latitude - m.origin.latitude) * METERS_PER_DEGREE - m.north;
    const positionGain = m.positionVar / (m.positionVar + variance);
    const speedGain = m.covariance / (m.positionVar + variance);
    m.east += positionGain * eastError;
    m.north += positionGain * northError;
    m.eastSpeed += speedGain * eastError;
    m.northSpeed += speedGain * northError;
    m.speedVar -= speedGain * m.covariance;
    m.positionVar *= 1 - positionGain;
    m.covariance *= 1 - positionGain;

    return {
      latitude: m.origin.latitude + m.north / METERS_PER_DEGREE,
      longitude: m.origin.longitude + m.east / m.metersPerLon,
    };
  }

  private addsToRoute(candidate: Coordinate): boolean {
    const last = this.lastRoutePoint;
    if (!last) return true;
    const { minProgressMeters, switchbackHeadingChange, minSwitchbackDistance, staleLocationMs } =
      this.config;
    const distance = distanceBetween(last, candidate);
    const movedEnough = distance >= Math.max(minProgressMeters, (candidate.accuracy ?? 0) * 0.25);
    const turned =
      headingDelta(candidate.heading, last.heading) >= switchbackHeadingChange &&
      distance >= minSwitchbackDistance;
    const isStale = candidate.timestamp - last.timestamp > staleLocationMs;
    return movedEnough || turned || isStale;
  }
}
