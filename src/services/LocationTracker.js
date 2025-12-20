import * as Location from 'expo-location';
import * as TaskManager from 'expo-task-manager';

const LOCATION_TASK_NAME = 'snowtrails-location-tracking';
const REQUESTED_DISTANCE_INTERVAL_METERS = 2; // Request granular updates for tight turns
const REQUESTED_TIME_INTERVAL_MS = 2500;
const MIN_GAIN_THRESHOLD_METERS = 0.3;
const MAX_GAIN_THRESHOLD_METERS = 2;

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

const clamp = (value, min, max) => Math.max(min, Math.min(max, value));

const getAltitudeAccuracy = (coord) =>
  coord?.verticalAccuracy ??
  coord?.altitudeAccuracy ??
  coord?.accuracy ??
  null;

const getAltitudeNoiseThreshold = (prev, curr) => {
  const accuracySamples = [];

  const prevAccuracy = getAltitudeAccuracy(prev);
  if (typeof prevAccuracy === 'number') {
    accuracySamples.push(prevAccuracy);
  }
  const currAccuracy = getAltitudeAccuracy(curr);
  if (typeof currAccuracy === 'number') {
    accuracySamples.push(currAccuracy);
  }

  if (accuracySamples.length === 0) {
    return MIN_GAIN_THRESHOLD_METERS;
  }

  const avgAccuracy =
    accuracySamples.reduce((sum, value) => sum + value, 0) /
    accuracySamples.length;

  return clamp(
    avgAccuracy * 0.1,
    MIN_GAIN_THRESHOLD_METERS,
    MAX_GAIN_THRESHOLD_METERS
  );
};

// Calculate elevation gain from an array of coordinates with altitude
export function calculateElevationGain(coordinates) {
  let totalGain = 0;
  for (let i = 1; i < coordinates.length; i++) {
    const prev = coordinates[i - 1];
    const curr = coordinates[i];
    if (prev.altitude != null && curr.altitude != null) {
      const diff = curr.altitude - prev.altitude;
      const noiseThreshold = getAltitudeNoiseThreshold(prev, curr);
      if (diff > noiseThreshold) {
        totalGain += diff;
      }
    }
  }
  return totalGain;
}

// Calculate total distance from an array of coordinates
export function calculateTotalDistance(coordinates) {
  let totalDistance = 0;
  for (let i = 1; i < coordinates.length; i++) {
    const prev = coordinates[i - 1];
    const curr = coordinates[i];
    totalDistance += calculateDistance(
      prev.latitude,
      prev.longitude,
      curr.latitude,
      curr.longitude
    );
  }
  return totalDistance;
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
