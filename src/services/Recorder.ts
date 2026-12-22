import type { Coordinate, LocationSample, RecordingSession, RecordingStats } from '../types';
import type { RecordingStore } from './RecordingStore';
import type { TerrainLookup } from './TerrainModel';
import { TrackProcessor } from './TrackProcessor';

/**
 * After an unexpected exit, an active recording carries on if its last point is this recent. Any
 * older and it is paused at that point. Otherwise, closing the app and driving home would add the
 * drive to the hike. The OS can't tell us whether it kept tracking: it restores the tracking task
 * at launch either way.
 */
const MAX_RECOVERY_GAP_MS = 10 * 60 * 1000;

export interface RecorderState {
  /** Null when nothing is being recorded. */
  session: RecordingSession | null;
  coordinates: Coordinate[];
  /** The latest filtered position, which can be ahead of the last recorded point. */
  currentPosition: Coordinate | null;
  /** True if this session was in progress when the app last closed. */
  wasRecovered: boolean;
}

export interface FinishedRoute {
  coordinates: Coordinate[];
  startedAt: number;
  stats: RecordingStats;
}

export type StartResult = 'started' | 'permission-denied' | 'tracking-failed';

export interface RecorderDependencies {
  openStore: () => Promise<
    Pick<RecordingStore, 'loadSession' | 'saveProgress' | 'finishSession' | 'deleteRecording'>
  >;
  tracker: {
    requestLocationPermission(): Promise<boolean>;
    isTrackingActive(): Promise<boolean>;
    startTracking(): Promise<boolean>;
    stopTracking(): Promise<void>;
  };
  createId: () => string;
  reportError: (error: unknown, operation: string) => void;
  terrainHeightAt?: TerrainLookup;
  now?: () => number;
}

const IDLE: RecorderState = {
  session: null,
  coordinates: [],
  currentPosition: null,
  wasRecovered: false,
};

export function getElapsedSeconds(session: RecordingSession, now: number): number {
  const stretchMs = session.stretchStartedAt === null ? 0 : now - session.stretchStartedAt;
  return Math.floor((session.accumulatedMs + Math.max(0, stretchMs)) / 1000);
}

/**
 * Owns the recording in progress. It lives outside React so that it keeps working with the screen
 * unmounted, and writes every point to disk so that it survives the app being killed.
 */
export class Recorder {
  private state = IDLE;
  private readonly subscribers = new Set<() => void>();
  private track: TrackProcessor;

  /** How many of `state.coordinates` are on disk. */
  private savedCount = 0;
  private lastSave: Promise<unknown> = Promise.resolve();
  private reportedSaveFailure = false;
  private isRestored = false;
  private lastOperation: Promise<unknown> = Promise.resolve();

  private readonly now: () => number;
  /** Settles after trying to restore an unfinished recording. Never rejects. */
  readonly ready: Promise<unknown>;

  constructor(private readonly deps: RecorderDependencies) {
    this.now = deps.now ?? Date.now;
    this.track = new TrackProcessor({ terrainHeightAt: deps.terrainHeightAt });
    this.ready = this.exclusive(() => this.restoreOnce());
  }

  readonly subscribe = (onChange: () => void) => {
    this.subscribers.add(onChange);
    return () => {
      this.subscribers.delete(onChange);
    };
  };

  readonly getState = () => this.state;

  private setState(state: RecorderState) {
    this.state = state;
    this.subscribers.forEach((notify) => notify());
  }

  private updateSession(changes: Partial<RecordingSession>) {
    const { session } = this.state;
    if (session) this.setState({ ...this.state, session: { ...session, ...changes } });
  }

  /**
   * Runs operations that turn tracking on or off one at a time. If they overlapped, a late stop
   * could switch off GPS for a recording that had just been resumed.
   */
  private exclusive<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.lastOperation.then(operation);
    this.lastOperation = result.catch(() => {});
    return result;
  }

  /** Returns false if the recording could not be read. Calling it again tries again. */
  private async restoreOnce(): Promise<boolean> {
    if (this.isRestored) return true;
    try {
      await this.restore();
      this.isRestored = true;
    } catch (error) {
      this.deps.reportError(error, 'restore');
    }
    return this.isRestored;
  }

  private async restore() {
    const store = await this.deps.openStore();
    const [restored, isTracking] = await Promise.all([
      store.loadSession(),
      this.deps.tracker.isTrackingActive(),
    ]);

    if (!restored) {
      // Tracking can outlive the recording it was for, for example after an update.
      if (isTracking) await this.deps.tracker.stopTracking();
      return;
    }

    const { session, coordinates } = restored;
    this.savedCount = coordinates.length;
    this.track = new TrackProcessor({
      terrainHeightAt: this.deps.terrainHeightAt,
      continueFrom: {
        distance: session.distance,
        elevationGain: session.elevationGain,
        lastPoint: coordinates.at(-1) ?? null,
      },
    });
    this.setState({ session, coordinates, currentPosition: null, wasRecovered: true });

    if (session.status === 'paused') {
      if (isTracking) await this.deps.tracker.stopTracking();
    } else if (this.now() - session.lastActivityAt > MAX_RECOVERY_GAP_MS) {
      await this.pauseAt(session.lastActivityAt);
    }
  }

  /**
   * Restarts location updates for a recovered recording. Call this once the app is on screen:
   * Android doesn't allow the tracking service to be started from the background.
   *
   * Returns false if an unfinished recording could not be read. It stays on disk for next time.
   */
  reconnect(): Promise<boolean> {
    return this.exclusive(async () => {
      if (!(await this.restoreOnce())) {
        await this.deps.tracker.stopTracking();
        return false;
      }
      const { session, wasRecovered } = this.state;
      if (wasRecovered && session?.status === 'recording') {
        if (!(await this.deps.tracker.startTracking())) await this.pauseAt(session.lastActivityAt);
      }
      return true;
    });
  }

  start(): Promise<StartResult> {
    return this.exclusive(async () => {
      if (this.state.session) return 'started';
      if (!(await this.deps.tracker.requestLocationPermission())) return 'permission-denied';
      if (!(await this.deps.tracker.startTracking())) return 'tracking-failed';

      const now = this.now();
      this.track = new TrackProcessor({ terrainHeightAt: this.deps.terrainHeightAt });
      this.savedCount = 0;
      this.reportedSaveFailure = false;
      // From here on, restoring would replace this recording with an older one.
      this.isRestored = true;
      this.setState({
        ...IDLE,
        session: {
          id: this.deps.createId(),
          status: 'recording',
          startedAt: now,
          distance: 0,
          elevationGain: 0,
          accumulatedMs: 0,
          stretchStartedAt: now,
          lastActivityAt: now,
        },
      });
      await this.save();
      return 'started';
    });
  }

  pause(): Promise<void> {
    return this.exclusive(() => this.pauseAt(this.now()));
  }

  private async pauseAt(time: number): Promise<void> {
    const { session } = this.state;
    if (session?.status !== 'recording') return;

    const stretchMs = time - (session.stretchStartedAt ?? time);
    this.updateSession({
      status: 'paused',
      accumulatedMs: session.accumulatedMs + Math.max(0, stretchMs),
      stretchStartedAt: null,
      lastActivityAt: time,
    });
    await Promise.all([this.save(), this.deps.tracker.stopTracking()]);
  }

  /** Returns false if location updates could not be started. */
  resume(): Promise<boolean> {
    return this.exclusive(async () => {
      if (this.state.session?.status !== 'paused') return true;
      if (!(await this.deps.tracker.startTracking())) return false;

      // Continue from the last recorded point, so that moving while paused isn't seen as a GPS jump.
      this.track.resume(this.state.coordinates.at(-1));
      const now = this.now();
      this.updateSession({ status: 'recording', stretchStartedAt: now, lastActivityAt: now });
      await this.save();
      return true;
    });
  }

  readonly handleLocations = async (samples: LocationSample[]): Promise<void> => {
    await this.ready;
    const { session } = this.state;
    if (session?.status !== 'recording') return;

    const added: Coordinate[] = [];
    let { currentPosition } = this.state;
    let { distance, elevationGain } = session;

    for (const sample of samples) {
      const result = this.track.process(sample);
      currentPosition = result.displayCoordinate ?? currentPosition;
      if (result.recordedCoordinate) added.push(result.recordedCoordinate);
      ({ distance, elevationGain } = result);
    }

    if (added.length === 0) {
      this.setState({
        ...this.state,
        session: { ...session, distance, elevationGain },
        currentPosition,
      });
      return;
    }
    this.setState({
      ...this.state,
      session: { ...session, distance, elevationGain, lastActivityAt: this.now() },
      coordinates: [...this.state.coordinates, ...added],
      currentPosition,
    });
    await this.save();
  };

  /** Saves the recording. If this rejects, the recording is still here and can be saved again. */
  finish(name: string): Promise<FinishedRoute> {
    return this.exclusive(async () => {
      await this.pauseAt(this.now());
      const { session } = this.state;
      if (!session) throw new Error('There is no recording to save');

      await this.inOrder(async () => {
        await this.writeProgress();
        await (await this.deps.openStore()).finishSession(session.id, name);
      });
      return this.clear();
    });
  }

  /** Throws the recording away. If this rejects, the recording is still here. */
  discard(): Promise<FinishedRoute | null> {
    return this.exclusive(async () => {
      await this.pauseAt(this.now());
      const { session } = this.state;
      if (!session) return null;

      await this.inOrder(async () => {
        await (await this.deps.openStore()).deleteRecording(session.id);
      });
      return this.clear();
    });
  }

  private clear(): FinishedRoute {
    const { session, coordinates } = this.state;
    if (!session) throw new Error('There is no recording to clear');
    this.setState(IDLE);
    return {
      coordinates,
      startedAt: session.startedAt,
      stats: {
        distance: session.distance,
        elevationGain: session.elevationGain,
        elapsedTime: getElapsedSeconds(session, this.now()),
      },
    };
  }

  /** Points that fail to save stay in memory and are included in the next attempt. */
  private async save(): Promise<void> {
    try {
      await this.inOrder(() => this.writeProgress());
    } catch (error) {
      // A full disk would otherwise report an error every few seconds.
      if (!this.reportedSaveFailure) this.deps.reportError(error, 'save');
      this.reportedSaveFailure = true;
    }
  }

  private async writeProgress(): Promise<void> {
    const { session, coordinates } = this.state;
    if (!session) return;
    const store = await this.deps.openStore();
    await store.saveProgress(session, coordinates.slice(this.savedCount), this.savedCount);
    this.savedCount = coordinates.length;
  }

  private inOrder<T>(task: () => Promise<T>): Promise<T> {
    const result = this.lastSave.then(task);
    this.lastSave = result.catch(() => {});
    return result;
  }
}
