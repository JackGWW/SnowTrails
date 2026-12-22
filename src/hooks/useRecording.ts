import { useEffect, useState, useSyncExternalStore } from 'react';
import { getElapsedSeconds } from '../services/Recorder';
import { recorder } from '../services/recording';
import type { RecordingSession } from '../types';

/** The recording in progress. Control it through `recorder` in services/recording. */
export function useRecording() {
  return useSyncExternalStore(recorder.subscribe, recorder.getState);
}

/** Recording time in seconds, updated every second while recording. */
export function useElapsedSeconds(session: RecordingSession | null): number {
  const [now, setNow] = useState(() => Date.now());
  const isRunning = session !== null && session.stretchStartedAt !== null;

  useEffect(() => {
    if (!isRunning) return;
    const interval = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(interval);
  }, [isRunning]);

  return session ? getElapsedSeconds(session, now) : 0;
}
