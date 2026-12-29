/** One GPS fix as delivered by the OS, flattened out of expo-location's shape. */
export interface LocationSample {
  latitude: number;
  longitude: number;
  altitude: number | null;
  /** Horizontal accuracy in metres. */
  accuracy: number | null;
  verticalAccuracy: number | null;
  speed: number | null;
  /** Unix time in milliseconds. */
  timestamp: number;
}

/** A sample that has been through the GPS filter. Its `altitude` is the corrected height. */
export interface Coordinate extends LocationSample {
  /**
   * The phone's own altitude. It is measured from the GPS ellipsoid, so it reads about 36 m lower
   * than height above sea level here. Null for points recorded before this existed.
   */
  rawAltitude: number | null;
  heading: number | null;
}

export type LatLng = Pick<Coordinate, 'latitude' | 'longitude'>;

export type TimedPosition = LatLng & Pick<Coordinate, 'timestamp'>;

export interface RecordingStats {
  /** Metres. */
  distance: number;
  /** Metres. */
  elevationGain: number;
  /** Seconds, excluding time spent paused. */
  elapsedTime: number;
}

/** A saved recording without its route, which is all the history list needs. */
export interface RecordingSummary {
  id: string;
  name: string;
  /** When the recording started, as Unix time in milliseconds. */
  date: number;
  stats: RecordingStats;
}

export interface Recording extends RecordingSummary {
  coordinates: Coordinate[];
}

/** A recording that has been started but not yet saved or deleted. */
export interface RecordingSession {
  id: string;
  status: 'recording' | 'paused';
  startedAt: number;
  distance: number;
  elevationGain: number;
  /** Time recorded before the current stretch, in milliseconds. */
  accumulatedMs: number;
  /** When the current stretch began, or null while paused. */
  stretchStartedAt: number | null;
  /** The last time anything was recorded. Bounds the elapsed time after a crash. */
  lastActivityAt: number;
  /** How long it was left on after the hike, if it has been stopped at the hike's end. Otherwise 0. */
  leftOnMs: number;
  /**
   * When the hike ended, if they have since driven off. The route can't tell after a restart,
   * because it lacks many of the fixes from a drive.
   */
  droveAt: number | null;
  /** The last time they said that they were still hiking, and what had made it look otherwise. */
  stillHiking: { at: number; reason: 'still' | 'drove' } | null;
}

/** Whether the map camera follows the user, and whether it also turns with them. */
export type LocationMode = 'off' | 'follow' | 'compass';

export type HistoryViewMode = 'hidden' | 'list' | 'detail';
