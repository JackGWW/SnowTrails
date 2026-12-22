import type { Coordinate, LocationSample } from '../types';
import { bearingBetween, distanceBetween } from '../utils/geo';

const DEFAULT_CONFIG = {
  minProgressMeters: 3,
  maxAccuracyMeters: 25, // Reject points with accuracy worse than this
  coldStartAccuracyThreshold: 12, // Consider GPS "locked" at this accuracy
  coldStartJumpThreshold: 30, // Reset start if jump exceeds this when accuracy improves
  maxRealisticSpeedMs: 12, // ~43 km/h - reject if implied speed exceeds this
  staleLocationMs: 8000,
  switchbackHeadingChange: 22,
  minSwitchbackDistance: 1.5,
  smoothingDistanceThreshold: 7,
  verticalNoiseThreshold: 1.2,
  minAltitudeCommit: 1,
};

export type GPSFilterConfig = typeof DEFAULT_CONFIG;

export interface FilterResult {
  /** Where to draw the user now. */
  displayCoordinate: Coordinate | null;
  /** The point to add to the route, or null if this sample should not be recorded. */
  recordedCoordinate: Coordinate | null;
}

type AltitudeChannel = 'display' | 'recorded';

const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));

const headingDelta = (currentHeading: number | null, previousHeading: number | null) => {
  if (currentHeading == null || previousHeading == null) return 0;
  const rawDelta = Math.abs(currentHeading - previousHeading);
  return rawDelta > 180 ? 360 - rawDelta : rawDelta;
};

const smoothCoordinate = (
  previousCoord: Coordinate | null,
  newCoord: Coordinate,
  distance: number,
  accuracy: number | null,
  config: GPSFilterConfig
): Coordinate => {
  if (!previousCoord) return newCoord;
  const needsSmoothing =
    distance < config.smoothingDistanceThreshold ||
    (accuracy != null && accuracy > 12);

  if (!needsSmoothing) {
    return newCoord;
  }

  const weight = clamp((accuracy ?? 10) / 50, 0.25, 0.65);

  return {
    ...newCoord,
    latitude:
      previousCoord.latitude +
      (newCoord.latitude - previousCoord.latitude) * (1 - weight),
    longitude:
      previousCoord.longitude +
      (newCoord.longitude - previousCoord.longitude) * (1 - weight),
  };
};

export class GPSFilter {
  private readonly config: GPSFilterConfig;
  private lastRecorded: Coordinate | null = null;
  private lastDisplay: Coordinate | null = null;
  private altitudeDrift: Record<AltitudeChannel, number> = { display: 0, recorded: 0 };
  /** Whether good accuracy has been seen since the last reset. */
  private gpsLocked = false;
  /** A possible start point, held until the GPS settles. */
  private pendingColdStart: Coordinate | null = null;

  constructor(config: Partial<GPSFilterConfig> = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  /** Starts over, continuing from `anchor` if the route already has points. */
  reset(anchor: Coordinate | null = null) {
    this.lastRecorded = anchor;
    this.lastDisplay = anchor;
    this.altitudeDrift = { display: 0, recorded: 0 };
    this.gpsLocked = false;
    this.pendingColdStart = null;
  }

  private smoothAltitude(
    previousAlt: number | null,
    newAlt: number | null,
    channel: AltitudeChannel,
    accuracy: number | null
  ): number | null {
    if (newAlt == null) return previousAlt;

    if (previousAlt == null) {
      this.altitudeDrift[channel] = 0;
      return newAlt;
    }

    const diff = newAlt - previousAlt;
    const absDiff = Math.abs(diff);

    const accuracyScale =
      accuracy != null ? clamp(accuracy / 12, 0.5, 2) : 1;
    const noiseThreshold = this.config.verticalNoiseThreshold * accuracyScale;
    const commitThreshold = Math.max(
      this.config.minAltitudeCommit * accuracyScale,
      this.config.minAltitudeCommit * 0.5
    );

    if (absDiff < noiseThreshold) {
      this.altitudeDrift[channel] += diff;
      if (Math.abs(this.altitudeDrift[channel]) >= commitThreshold) {
        const committed = this.altitudeDrift[channel];
        this.altitudeDrift[channel] = 0;
        return previousAlt + committed;
      }
      // Preserve more altitude for recorded channel to maintain cumulative gain
      const smallChangeFactor = channel === 'recorded' ? 0.75 : 0.35;
      return previousAlt + diff * smallChangeFactor;
    }

    this.altitudeDrift[channel] = 0;
    // Preserve more altitude for recorded channel to maintain cumulative gain
    const largeChangeFactor = channel === 'recorded' ? 0.95 : 0.75;
    return previousAlt + diff * largeChangeFactor;
  }

  processSample(sample: LocationSample): FilterResult {
    const { accuracy } = sample;

    // Reject points with very poor accuracy - don't even use for display
    if (accuracy != null && accuracy > this.config.maxAccuracyMeters) {
      return { displayCoordinate: this.lastDisplay, recordedCoordinate: null };
    }

    const candidateDisplay = this.createDisplayCoordinate(sample);
    this.lastDisplay = candidateDisplay;

    // Check if we've achieved GPS lock (good accuracy)
    const hasGoodAccuracy =
      accuracy != null && accuracy <= this.config.coldStartAccuracyThreshold;

    if (!this.lastRecorded) {
      // First point handling with cold-start detection
      return this.handleInitialCoordinate(candidateDisplay, accuracy, hasGoodAccuracy);
    }

    // Check for unrealistic speed (GPS glitch even with good accuracy)
    if (!this.isRealisticSpeed(this.lastRecorded, candidateDisplay)) {
      return {
        displayCoordinate: candidateDisplay,
        recordedCoordinate: null,
      };
    }

    const shouldRecord = this.shouldRecordCoordinate(this.lastRecorded, candidateDisplay, accuracy);

    if (!shouldRecord) {
      return {
        displayCoordinate: candidateDisplay,
        recordedCoordinate: null,
      };
    }

    const heading = bearingBetween(this.lastRecorded, candidateDisplay);

    // Smooth altitude separately for recorded channel to preserve cumulative gain
    const recordedAltitude = this.smoothAltitude(
      this.lastRecorded.altitude,
      sample.altitude,
      'recorded',
      sample.verticalAccuracy ?? sample.accuracy
    );

    const smoothedRecorded: Coordinate = {
      ...candidateDisplay,
      heading,
      altitude: recordedAltitude,
    };

    this.lastRecorded = smoothedRecorded;

    return {
      displayCoordinate: candidateDisplay,
      recordedCoordinate: smoothedRecorded,
    };
  }

  // Handle the first coordinate with cold-start awareness
  private handleInitialCoordinate(
    candidateDisplay: Coordinate,
    accuracy: number | null,
    hasGoodAccuracy: boolean
  ): FilterResult {
    if (!this.gpsLocked && !hasGoodAccuracy) {
      // GPS not locked yet and current accuracy is mediocre
      // Buffer this as a potential start point but don't record yet
      this.pendingColdStart = {
        ...candidateDisplay,
        heading: null,
        accuracy,
      };
      return {
        displayCoordinate: candidateDisplay,
        recordedCoordinate: null,
      };
    }

    if (!this.gpsLocked && hasGoodAccuracy) {
      // GPS just locked! Check if we need to discard cold-start buffer
      this.gpsLocked = true;

      if (this.pendingColdStart) {
        const jumpDistance = distanceBetween(this.pendingColdStart, candidateDisplay);

        if (jumpDistance > this.config.coldStartJumpThreshold) {
          // Big jump detected - discard buffered point, use current as start
          this.pendingColdStart = null;
        }
      }

      // Use buffered point if no big jump, otherwise use current
      const startPoint = this.pendingColdStart ?? candidateDisplay;
      const initialCoordinate = {
        ...startPoint,
        heading: null,
      };
      this.lastRecorded = initialCoordinate;
      this.pendingColdStart = null;

      return {
        displayCoordinate: candidateDisplay,
        recordedCoordinate: initialCoordinate,
      };
    }

    // GPS already locked or this is the first good-accuracy point
    this.gpsLocked = true;
    const initialCoordinate = {
      ...candidateDisplay,
      heading: null,
    };
    this.lastRecorded = initialCoordinate;
    return {
      displayCoordinate: candidateDisplay,
      recordedCoordinate: initialCoordinate,
    };
  }

  // Check if movement between two points implies realistic speed
  private isRealisticSpeed(prev: Coordinate, curr: Coordinate): boolean {
    const timeDiffMs = Math.abs(curr.timestamp - prev.timestamp);
    if (timeDiffMs === 0) return true;

    const distance = distanceBetween(prev, curr);

    const speedMs = distance / (timeDiffMs / 1000);
    return speedMs <= this.config.maxRealisticSpeedMs;
  }

  private createDisplayCoordinate(sample: LocationSample): Coordinate {
    const distanceFromDisplay = this.lastDisplay ? distanceBetween(this.lastDisplay, sample) : 0;
    const smoothed = smoothCoordinate(
      this.lastDisplay,
      { ...sample, heading: null },
      distanceFromDisplay,
      sample.accuracy,
      this.config
    );

    return {
      ...smoothed,
      altitude: this.smoothAltitude(
        this.lastDisplay?.altitude ?? null,
        sample.altitude,
        'display',
        sample.verticalAccuracy ?? sample.accuracy
      ),
    };
  }

  private shouldRecordCoordinate(
    lastRecorded: Coordinate,
    candidate: Coordinate,
    accuracy: number | null
  ): boolean {
    const distance = distanceBetween(lastRecorded, candidate);
    const headingChange = headingDelta(
      bearingBetween(lastRecorded, candidate),
      lastRecorded.heading
    );

    const accuracyAwareThreshold = Math.max(
      this.config.minProgressMeters,
      (accuracy ?? 0) * 0.25
    );
    const movedEnough = distance >= accuracyAwareThreshold;
    const isStale = candidate.timestamp - lastRecorded.timestamp > this.config.staleLocationMs;
    const turnDetected =
      headingChange >= this.config.switchbackHeadingChange &&
      distance >= this.config.minSwitchbackDistance;

    return movedEnough || turnDetected || isStale;
  }
}
