import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

const LOCATION_TASK_NAME = 'snowtrails-location-tracking';
const REQUESTED_DISTANCE_INTERVAL_METERS = 2; // Request granular updates for tight turns
const REQUESTED_TIME_INTERVAL_MS = 2500;

// Event listeners for location updates
let locationListeners = [];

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

// Format duration in seconds to HH:MM:SS
export function formatDuration(seconds) {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);
  return `${hrs.toString().padStart(2, '0')}:${mins
    .toString()
    .padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

// Format distance in meters to km with 1 decimal place
export function formatDistance(meters) {
  return (meters / 1000).toFixed(1);
}

// Format elevation in meters with no decimal places
export function formatElevation(meters) {
  return Math.round(meters);
}

// Subscribe to location updates
export function subscribeToLocationUpdates(callback) {
  locationListeners.push(callback);
  return () => {
    locationListeners = locationListeners.filter((cb) => cb !== callback);
  };
}

// Notify all listeners of new location
function notifyListeners(location) {
  locationListeners.forEach((callback) => callback(location));
}

// Define the location tracking task (guarded to prevent crashes during Fast Refresh)
if (!TaskManager.isTaskDefined(LOCATION_TASK_NAME)) {
  TaskManager.defineTask(LOCATION_TASK_NAME, ({ data, error }) => {
    if (error) {
      console.error('Location tracking error:', error);
      return;
    }
    if (data) {
      const { locations } = data;
      if (locations && locations.length > 0) {
        // Process each location update
        locations.forEach((location) => {
          notifyListeners(formatLocationSample(location));
        });
      }
    }
  });
}

// Request foreground location permissions (While Using)
// This is sufficient for recording during active sessions
export async function requestForegroundPermissions() {
  const { status } = await Location.requestForegroundPermissionsAsync();
  if (status !== 'granted') {
    return { granted: false, reason: 'foreground' };
  }
  return { granted: true };
}

// Check if location tracking is active
export async function isTrackingActive() {
  return await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
}

// Start location tracking with foreground permissions
// Works with "While Using" permissions - continues when app goes to background during active session
// Uses foreground service on Android (shows notification) and background modes on iOS
export async function startTracking() {
  const isStarted = await isTrackingActive();
  if (isStarted) {
    return true;
  }

  try {
    await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
      accuracy: Location.Accuracy.Highest,
      timeInterval: REQUESTED_TIME_INTERVAL_MS,
      distanceInterval: REQUESTED_DISTANCE_INTERVAL_METERS,
      foregroundService: {
        notificationTitle: 'Recording Snowshoe Route',
        notificationBody: 'SnowTrails is recording your route',
        notificationColor: '#2E3A52',
      },
      pausesUpdatesAutomatically: false,
      activityType: Location.ActivityType.Fitness,
    });
    return true;
  } catch (error) {
    console.error('Failed to start location tracking:', error);
    return false;
  }
}

// Stop location tracking
export async function stopTracking() {
  const isStarted = await isTrackingActive();
  if (!isStarted) {
    return true;
  }

  try {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
    return true;
  } catch (error) {
    console.error('Failed to stop location tracking:', error);
    return false;
  }
}

function formatLocationSample(location) {
  const coords = location.coords ?? {};
  return {
    latitude: coords.latitude,
    longitude: coords.longitude,
    altitude: coords.altitude,
    accuracy: coords.accuracy,
    horizontalAccuracy: coords.accuracy,
    verticalAccuracy: coords.altitudeAccuracy,
    altitudeAccuracy: coords.altitudeAccuracy,
    speed: coords.speed,
    timestamp: location.timestamp,
  };
}
