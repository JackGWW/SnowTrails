// Frozen copy of the pipeline that shipped in app 2.2.3 (GPSFilter + elevation accumulator), kept as the
// baseline the bench compares against. Do not improve this file.
// Calculate distance between two coordinates using Haversine formula
export function calculateDistance(lat1, lon1, lat2, lon2) {
  const R = 6371000; // Earth's radius in meters
  const dLat = toRadians(lat2 - lat1);
  const dLon = toRadians(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRadians(lat1)) *
      Math.cos(toRadians(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c; // Distance in meters
}

function toRadians(degrees) {
  return degrees * (Math.PI / 180);
}

const ELEVATION_GAIN_DEFAULTS = {
  minCommitMeters: 3,
  maxVerticalAccuracyMeters: 15,
};

// Accumulates small positive altitude deltas and commits them in chunks.
// This avoids counting GPS jitter while still capturing slow climbs.
export function createElevationGainAccumulator(config = {}) {
  const minCommitMeters =
    config.minCommitMeters ?? ELEVATION_GAIN_DEFAULTS.minCommitMeters;
  const maxVerticalAccuracyMeters =
    config.maxVerticalAccuracyMeters ??
    ELEVATION_GAIN_DEFAULTS.maxVerticalAccuracyMeters;
  let pendingGainMeters = 0;

  const add = (prev, curr) => {
    if (prev?.altitude == null || curr?.altitude == null) return 0;

    const verticalAccuracy =
      curr?.verticalAccuracy ?? curr?.altitudeAccuracy ?? curr?.accuracy ?? null;
    if (verticalAccuracy != null && verticalAccuracy > maxVerticalAccuracyMeters) {
      return 0;
    }

    const diff = curr.altitude - prev.altitude;
    if (diff <= 0) return 0;

    // Only commit gain once enough uphill change has accumulated.
    pendingGainMeters += diff;
    if (pendingGainMeters >= minCommitMeters) {
      const committed = pendingGainMeters;
      pendingGainMeters = 0;
      return committed;
    }

    return 0;
  };

  const reset = () => {
    pendingGainMeters = 0;
  };

  return { add, reset };
}

// Calculate distance between two coordinate objects
// Note: GPSFilter already applies minimum distance threshold before recording
export function calculateIncrementalDistance(prev, curr) {
  if (!prev || !curr) return 0;
  return calculateDistance(
    prev.latitude,
    prev.longitude,
    curr.latitude,
    curr.longitude
  );
}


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



const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const normalizeSample = (location) => {
  if (!location) return null;
  const coords = location.coords ?? location;
  const latitude = coords?.latitude ?? location.latitude ?? null;
  const longitude = coords?.longitude ?? location.longitude ?? null;

  if (latitude == null || longitude == null) {
    return null;
  }

  return {
    latitude,
    longitude,
    altitude: coords?.altitude ?? location.altitude ?? null,
    accuracy: coords?.accuracy ?? location.accuracy ?? null,
    horizontalAccuracy: coords?.accuracy ?? location.horizontalAccuracy ?? null,
    verticalAccuracy:
      coords?.altitudeAccuracy ??
      location.altitudeAccuracy ??
      location.verticalAccuracy ??
      null,
    timestamp: location.timestamp ?? Date.now(),
    speed: coords?.speed ?? location.speed ?? null,
  };
};

const calculateBearing = (start, end) => {
  if (!start || !end) return null;
  const lat1 = toRadians(start.latitude);
  const lat2 = toRadians(end.latitude);
  const dLon = toRadians(end.longitude - start.longitude);

  const y = Math.sin(dLon) * Math.cos(lat2);
  const x =
    Math.cos(lat1) * Math.sin(lat2) -
    Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLon);

  const bearing = Math.atan2(y, x);
  return ((bearing * 180) / Math.PI + 360) % 360;
};

const headingDelta = (currentHeading, previousHeading) => {
  if (currentHeading == null || previousHeading == null) return 0;
  const rawDelta = Math.abs(currentHeading - previousHeading);
  return rawDelta > 180 ? 360 - rawDelta : rawDelta;
};

const smoothCoordinate = (previousCoord, newCoord, distance, accuracy, config) => {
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
  constructor(config = {}) {
    this.config = { ...DEFAULT_CONFIG, ...config };
    this.lastRecorded = null;
    this.lastDisplay = null;
    this.altitudeDriftDisplay = 0;
    this.altitudeDriftRecorded = 0;
    this.gpsLocked = false; // Track if we've achieved good accuracy
    this.pendingColdStart = null; // Buffer for potential cold-start coordinates
  }

  reset(anchor = null) {
    this.lastRecorded = anchor;
    this.lastDisplay = anchor;
    this.altitudeDriftDisplay = 0;
    this.altitudeDriftRecorded = 0;
    this.gpsLocked = false;
    this.pendingColdStart = null;
  }

  smoothAltitude(previousAlt, newAlt, channel, accuracy = null) {
    const driftKey =
      channel === 'display' ? 'altitudeDriftDisplay' : 'altitudeDriftRecorded';

    if (newAlt == null) {
      return previousAlt ?? null;
    }

    if (previousAlt == null) {
      this[driftKey] = 0;
      return newAlt;
    }

    const diff = newAlt - previousAlt;
    const absDiff = Math.abs(diff);

    const accuracyScale =
      accuracy != null ? clamp((accuracy ?? 12) / 12, 0.5, 2) : 1;
    const noiseThreshold = this.config.verticalNoiseThreshold * accuracyScale;
    const commitThreshold = Math.max(
      this.config.minAltitudeCommit * accuracyScale,
      this.config.minAltitudeCommit * 0.5
    );

    if (absDiff < noiseThreshold) {
      this[driftKey] += diff;
      if (Math.abs(this[driftKey]) >= commitThreshold) {
        const committed = this[driftKey];
        this[driftKey] = 0;
        return previousAlt + committed;
      }
      // Preserve more altitude for recorded channel to maintain cumulative gain
      const smallChangeFactor = channel === 'recorded' ? 0.75 : 0.35;
      return previousAlt + diff * smallChangeFactor;
    }

    this[driftKey] = 0;
    // Preserve more altitude for recorded channel to maintain cumulative gain
    const largeChangeFactor = channel === 'recorded' ? 0.95 : 0.75;
    return previousAlt + diff * largeChangeFactor;
  }

  processSample(location) {
    const normalized = normalizeSample(location);

    if (!normalized) {
      return { displayCoordinate: this.lastDisplay, recordedCoordinate: null };
    }

    const accuracy = normalized.horizontalAccuracy ?? normalized.accuracy ?? null;

    // Reject points with very poor accuracy - don't even use for display
    if (accuracy != null && accuracy > this.config.maxAccuracyMeters) {
      return { displayCoordinate: this.lastDisplay, recordedCoordinate: null };
    }

    const candidateDisplay = this.createDisplayCoordinate(normalized, accuracy);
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

    const shouldRecord = this.shouldRecordCoordinate(candidateDisplay, accuracy);

    if (!shouldRecord) {
      return {
        displayCoordinate: candidateDisplay,
        recordedCoordinate: null,
      };
    }

    const heading = calculateBearing(this.lastRecorded, candidateDisplay);

    // Smooth altitude separately for recorded channel to preserve cumulative gain
    const verticalAccuracy =
      normalized.verticalAccuracy ??
      normalized.altitudeAccuracy ??
      normalized.accuracy ??
      null;

    const recordedAltitude = this.smoothAltitude(
      this.lastRecorded?.altitude ?? null,
      normalized.altitude,
      'recorded',
      verticalAccuracy
    );

    const smoothedRecorded = {
      ...candidateDisplay,
      heading,
      altitude: recordedAltitude ?? this.lastRecorded.altitude,
    };

    this.lastRecorded = smoothedRecorded;

    return {
      displayCoordinate: candidateDisplay,
      recordedCoordinate: smoothedRecorded,
    };
  }

  // Handle the first coordinate with cold-start awareness
  handleInitialCoordinate(candidateDisplay, accuracy, hasGoodAccuracy) {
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
        const jumpDistance = calculateDistance(
          this.pendingColdStart.latitude,
          this.pendingColdStart.longitude,
          candidateDisplay.latitude,
          candidateDisplay.longitude
        );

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
  isRealisticSpeed(prev, curr) {
    if (!prev?.timestamp || !curr?.timestamp) return true;

    const timeDiffMs = Math.abs(curr.timestamp - prev.timestamp);
    if (timeDiffMs === 0) return true;

    const distance = calculateDistance(
      prev.latitude,
      prev.longitude,
      curr.latitude,
      curr.longitude
    );

    const speedMs = distance / (timeDiffMs / 1000);
    return speedMs <= this.config.maxRealisticSpeedMs;
  }

  createDisplayCoordinate(normalized, accuracy) {
    const distanceFromDisplay = this.lastDisplay
      ? calculateDistance(
          this.lastDisplay.latitude,
          this.lastDisplay.longitude,
          normalized.latitude,
          normalized.longitude
        )
      : 0;

    const smoothedPosition = smoothCoordinate(
      this.lastDisplay,
      normalized,
      distanceFromDisplay,
      accuracy,
      this.config
    );

    const verticalAccuracy =
      smoothedPosition.verticalAccuracy ??
      smoothedPosition.altitudeAccuracy ??
      smoothedPosition.accuracy ??
      null;

    return {
      ...smoothedPosition,
      altitude: this.smoothAltitude(
        this.lastDisplay?.altitude ?? null,
        smoothedPosition.altitude,
        'display',
        verticalAccuracy
      ),
    };
  }

  shouldRecordCoordinate(candidate, accuracy) {
    const distance = calculateDistance(
      this.lastRecorded.latitude,
      this.lastRecorded.longitude,
      candidate.latitude,
      candidate.longitude
    );

    const timeDelta =
      candidate.timestamp && this.lastRecorded.timestamp
        ? candidate.timestamp - this.lastRecorded.timestamp
        : this.config.staleLocationMs + 1;

    const bearing = calculateBearing(this.lastRecorded, candidate);
    const headingChange = headingDelta(bearing, this.lastRecorded.heading);

    const accuracyAwareThreshold = Math.max(
      this.config.minProgressMeters,
      (accuracy ?? 0) * 0.25
    );
    const movedEnough = distance >= accuracyAwareThreshold;
    const isStale = timeDelta > this.config.staleLocationMs;
    const turnDetected =
      headingChange >= this.config.switchbackHeadingChange &&
      distance >= this.config.minSwitchbackDistance;

    if (
      accuracy != null &&
      accuracy > this.config.maxAccuracyMeters &&
      distance < accuracy * 0.5 &&
      !isStale
    ) {
      return false;
    }

    if (!movedEnough && !turnDetected && !isStale) {
      return false;
    }

    return true;
  }

  getCurrentPosition() {
    return this.lastDisplay;
  }
}

export function createGPSFilter(config) {
  return new GPSFilter(config);
}

/** Replays raw samples exactly as useRecording did. */
export function runLegacy(points) {
  const filter = new GPSFilter(), gainer = createElevationGainAccumulator();
  let last = null, distance = 0, gain = 0;
  for (const p of points) {
    const { recordedCoordinate: c } = filter.processSample(p);
    if (!c) continue;
    if (last) { distance += calculateIncrementalDistance(last, c); gain += gainer.add(last, c); }
    last = c;
  }
  return { distance, gain };
}
