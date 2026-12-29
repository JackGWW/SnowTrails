import { formatClockTime, formatDistance, formatElevation, formatTime } from '../utils/formatters';
import { getElapsedSeconds, type Recorder } from './Recorder';

/** What the lock screen shows about the hike. */
export interface HikeCard {
  isRecording: boolean;
  status: string;
  /** Kilometres. */
  distance: string;
  /** Metres. */
  climb: string;
  /** When this was made. While recording, the phone counts on by itself from `countsFrom`. */
  time: string;
  /** When the hike would have started without its breaks, as Unix time in milliseconds. */
  countsFrom: number;
}

/** The part that differs between iOS and Android. See `systemCard`. */
export interface SystemCard {
  show(card: HikeCard): Promise<void>;
  hide(): Promise<void>;
}

/** Small changes wait for each other this long, to go easy on the battery. */
const MIN_UPDATE_MS = 10 * 1000;
/** Even without a change, to tell iOS that we are still recording. */
const REFRESH_MS = 30 * 1000;

interface RecordingCard {
  /** Shows the card again, in case the phone has lost it or put something else in its place. */
  refresh(): void;
}

interface Dependencies {
  recorder: Pick<Recorder, 'ready' | 'subscribe' | 'getState' | 'getHikeEnd' | 'getRouteUntil'>;
  system: SystemCard;
  reportError: (error: unknown, operation: string) => void;
  now?: () => number;
}

/**
 * Keeps the card on the lock screen the same as the recording. It has no timer of its own, because
 * those don't run reliably with the phone locked: every location is a chance to update.
 */
export function keepCardUpdated({
  recorder,
  system,
  reportError,
  now = Date.now,
}: Dependencies): RecordingCard {
  let shown: { key: string | null; status: string | null; at: number } | null = null;
  let lastTask: Promise<unknown> = Promise.resolve();
  let hasReportedError = false;
  let isReady = false;

  const run = (operation: string, task: () => Promise<void>) => {
    lastTask = lastTask.then(task).catch((error) => {
      if (!hasReportedError) reportError(error, operation);
      hasReportedError = true;
      // Try again next time.
      shown = null;
    });
  };

  const update = () => {
    const time = now();
    const card = describe(recorder, time);
    const status = card && card.status;
    const key = card && [card.status, card.distance, card.climb, card.countsFrom].join();
    if (shown && shown.status === status) {
      const age = time - shown.at;
      if (age < (shown.key === key ? REFRESH_MS : MIN_UPDATE_MS)) return;
      // There is nothing to keep fresh without a recording.
      if (!card) return;
    }
    shown = { key, status, at: time };
    if (card) run('show-card', () => system.show(card));
    else run('hide-card', () => system.hide());
  };

  // Before that, there may be a recording that hasn't been read yet, with its card still showing.
  void recorder.ready.then(() => {
    isReady = true;
    update();
    recorder.subscribe(update);
  });

  return {
    refresh() {
      if (!isReady || (shown && !recorder.getState().session)) return;
      shown = null;
      update();
    },
  };
}

function describe(recorder: Dependencies['recorder'], now: number): HikeCard | null {
  const { session } = recorder.getState();
  if (!session) return null;
  const isRecording = session.status === 'recording';
  // While recording, the end is only a guess, and the app asks about it.
  const end = isRecording ? null : recorder.getHikeEnd();
  const { distance, elevationGain } = (end && recorder.getRouteUntil(end.time)?.stats) ?? session;
  const elapsed = getElapsedSeconds(session, now);
  return {
    isRecording,
    status: isRecording ? 'Recording' : end ? `Finished at ${formatClockTime(end.time)}` : 'Paused',
    distance: formatDistance(distance),
    climb: formatElevation(elevationGain),
    time: formatTime(elapsed),
    countsFrom: (session.stretchStartedAt ?? now) - session.accumulatedMs,
  };
}
