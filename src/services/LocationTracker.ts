import * as Location from 'expo-location';
import * as Sentry from '@sentry/react-native';
import * as TaskManager from 'expo-task-manager';
import type { LocationSample } from '../types';

const LOCATION_TASK_NAME = 'snowtrails-location-tracking';

/** The OS may stop running us once this settles, so it should cover any saving. */
type LocationListener = (samples: LocationSample[]) => Promise<void>;

const listeners = new Set<LocationListener>();

export function subscribeToLocationUpdates(listener: LocationListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function toSample({ coords, timestamp }: Location.LocationObject): LocationSample {
  return {
    latitude: coords.latitude,
    longitude: coords.longitude,
    altitude: coords.altitude,
    accuracy: coords.accuracy,
    verticalAccuracy: coords.altitudeAccuracy,
    speed: coords.speed,
    timestamp,
  };
}

// Must run at import time: the OS can start the app in the background just to deliver locations.
// Guarded because Fast Refresh re-runs this module.
if (!TaskManager.isTaskDefined(LOCATION_TASK_NAME)) {
  TaskManager.defineTask<{ locations?: Location.LocationObject[] }>(
    LOCATION_TASK_NAME,
    async ({ data, error }) => {
      if (error) {
        Sentry.captureMessage(`Location tracking error: ${error.message}`);
        return;
      }
      const samples = (data?.locations ?? []).map(toSample);
      if (samples.length > 0) {
        await Promise.all([...listeners].map((listener) => listener(samples)));
      }
    }
  );
}

/** "While using" permission is enough: recordings always start in the foreground. */
export async function requestLocationPermission(): Promise<boolean> {
  const { status } = await Location.requestForegroundPermissionsAsync();
  return status === 'granted';
}

export function isTrackingActive(): Promise<boolean> {
  return Location.hasStartedLocationUpdatesAsync(LOCATION_TASK_NAME);
}

/**
 * Starts location updates that continue in the background, using a foreground service on Android
 * and the location background mode on iOS. If updates are already running, this restarts them.
 */
export async function startTracking(): Promise<boolean> {
  try {
    await Location.startLocationUpdatesAsync(LOCATION_TASK_NAME, {
      accuracy: Location.Accuracy.Highest,
      timeInterval: 2500,
      distanceInterval: 2, // Granular enough for tight switchbacks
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
    Sentry.captureException(error, { tags: { service: 'LocationTracker', operation: 'start' } });
    return false;
  }
}

export async function stopTracking(): Promise<void> {
  try {
    if (await isTrackingActive()) {
      await Location.stopLocationUpdatesAsync(LOCATION_TASK_NAME);
    }
  } catch (error) {
    Sentry.captureException(error, { tags: { service: 'LocationTracker', operation: 'stop' } });
  }
}
