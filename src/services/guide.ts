/** The app's one route guide. It gets its positions from the recorder while that is recording. */
import Storage from 'expo-sqlite/kv-store';
import type { LatLng } from '../types';
import { clearOffRoute, notifyOffRoute } from './hikeReminders';
import { recorder } from './recording';
import { RouteGuide } from './RouteGuide';
import { reportError, track } from './telemetry';

const STORAGE_KEY = 'followed-route';

export const guide = new RouteGuide({
  isRecording: () => recorder.getState().session !== null,
  getRecordingStart: () => {
    const { session, coordinates } = recorder.getState();
    return session ? (coordinates[0] ?? null) : null;
  },
  track,
  offRoute: { notify: () => void notifyOffRoute(), clear: () => void clearOffRoute() },
  storage: {
    get: () => Storage.getItemSync(STORAGE_KEY),
    set(value) {
      if (value === null) Storage.removeItemSync(STORAGE_KEY);
      else Storage.setItemSync(STORAGE_KEY, value);
    },
  },
});

let previous = recorder.getState();
function followRecorder() {
  const state = recorder.getState();
  const hadSession = previous.session !== null;
  const hasMoved = state.currentPosition !== previous.currentPosition;
  previous = state;

  if (!state.session) {
    if (hadSession) guide.endHike();
    return;
  }
  if (!hadSession) {
    if (state.wasRecovered) guide.resumeRoute();
    else guide.startShown();
  }
  const { currentPosition } = state;
  if (currentPosition && hasMoved) guide.handlePosition(currentPosition, currentPosition);
}

recorder.subscribe(() => {
  try {
    followRecorder();
  } catch (error) {
    // This runs inside the recorder, which has to carry on whatever happens here.
    reportError(error, { service: 'guide', operation: 'follow-recorder' });
  }
});

/** Takes a location from the map, which only has them while it is on screen. */
export function handleMapLocation({
  heading,
  ...position
}: LatLng & { heading?: number | null }) {
  guide.setHeading(heading ?? null);
  const { session, currentPosition } = recorder.getState();
  if (session?.status === 'recording' && currentPosition) return;
  // Mostly only the compass has changed.
  const previous = guide.getState().position;
  const hasMoved =
    previous?.latitude !== position.latitude || previous.longitude !== position.longitude;
  if (hasMoved) guide.handlePosition(position);
}
