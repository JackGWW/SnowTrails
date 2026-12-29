import type { Coordinate, LocationSample } from '../types';
import { distanceBetween } from '../utils/geo';
import { ElevationTracker } from './ElevationTracker';
import { GPSFilter } from './GPSFilter';
import type { TerrainLookup } from './TerrainModel';

/**
 * Distance is counted in straight steps of at least this length. Shorter steps count GPS wobble as
 * walking (including while standing still); longer ones cut corners. Tuned in evals/tracking.
 */
const DISTANCE_STEP_METERS = 8;

export interface TrackResult {
  /** Where to draw the user now. */
  displayCoordinate: Coordinate | null;
  /**
   * The point to add to the route, or null if this sample adds none. Its `altitude` is the
   * corrected height.
   */
  recordedCoordinate: Coordinate | null;
  /** Total so far, in metres. */
  distance: number;
  /** Total so far, in metres. */
  elevationGain: number;
}

export interface TrackProcessorOptions {
  terrainHeightAt?: TerrainLookup;
  /** Carries on with a route recorded before the app was restarted. */
  continueFrom?: { distance: number; elevationGain: number; lastPoint: Coordinate | null };
}

/**
 * Turns raw locations into a route with its distance and climb. It uses nothing from React or Expo,
 * so that the eval bench runs exactly this code.
 */
export class TrackProcessor {
  private readonly filter = new GPSFilter();
  private readonly elevation: ElevationTracker;
  private readonly previousGain: number;
  private distanceAnchor: Coordinate | null;
  private distance: number;
  private elevationGain: number;

  constructor({ terrainHeightAt, continueFrom }: TrackProcessorOptions = {}) {
    const lastPoint = continueFrom?.lastPoint ?? null;
    this.elevation = new ElevationTracker(terrainHeightAt, lastPoint);
    this.previousGain = this.elevationGain = continueFrom?.elevationGain ?? 0;
    this.distance = continueFrom?.distance ?? 0;
    this.distanceAnchor = lastPoint;
    this.filter.reset(lastPoint);
  }

  /** Call when resuming after a pause, so that moving while paused isn't seen as a GPS jump. */
  resume(lastPoint: Coordinate | null = null) {
    this.filter.reset(lastPoint);
  }

  process(sample: LocationSample): TrackResult {
    const { displayCoordinate, acceptedCoordinate, isRoutePoint } =
      this.filter.processSample(sample);
    let recordedCoordinate: Coordinate | null = null;

    if (acceptedCoordinate) {
      this.distanceAnchor ??= acceptedCoordinate;
      const step = distanceBetween(this.distanceAnchor, acceptedCoordinate);
      if (step >= DISTANCE_STEP_METERS) {
        this.distance += step;
        this.distanceAnchor = acceptedCoordinate;
      }

      const { height, gain } = this.elevation.add(acceptedCoordinate);
      this.elevationGain = this.previousGain + gain;
      if (isRoutePoint) recordedCoordinate = { ...acceptedCoordinate, altitude: height };
    }

    return {
      displayCoordinate,
      recordedCoordinate,
      distance: this.distance,
      elevationGain: this.elevationGain,
    };
  }
}

/** Distance and climb of an already recorded route, for when only part of it is kept. */
export function measureRoute(
  coordinates: Coordinate[],
  terrainHeightAt?: TerrainLookup
): { distance: number; elevationGain: number } {
  const elevation = new ElevationTracker(terrainHeightAt);
  let anchor = coordinates[0];
  let distance = 0;
  let elevationGain = 0;
  for (const point of coordinates) {
    const step = distanceBetween(anchor!, point);
    if (step >= DISTANCE_STEP_METERS) {
      distance += step;
      anchor = point;
    }
    // Recordings from before raw altitudes were kept only have the one.
    elevationGain = elevation.add({ ...point, altitude: point.rawAltitude ?? point.altitude }).gain;
  }
  return { distance, elevationGain };
}
