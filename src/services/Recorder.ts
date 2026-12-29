import type { Coordinate, LatLng, LocationSample, RecordingSession, RecordingStats } from '../types';
import { toRouteProperties } from '../utils/routeProperties';
import { HikeWatch, type HikeEnd } from './HikeWatch';
import type { RecordingStore } from './RecordingStore';
import type { PauseReason, RecordingProperties, Track } from './telemetry';
import type { TerrainLookup } from './TerrainModel';
import { measureRoute, TrackProcessor } from './TrackProcessor';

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

/** Why is null if the app has been closed since. */
export type RecordedHikeEnd = { time: number; reason: HikeEnd['reason'] | null };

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
  track: Track;
  /** From 0 to 1, or null if the phone won't say. */
  getBatteryLevel?: () => Promise<number | null>;
  terrainHeightAt?: TerrainLookup;
  /** In metres. */
  distanceToTrail: (point: LatLng) => number;
  /** For people who forget to stop recording. None of these may reject. */
  reminders: {
    remindIfStill(arrivedAt: number): Promise<void>;
    remindAfterDriving(): Promise<void>;
    cancelReminders(): Promise<void>;
  };
  now?: () => number;
}

const IDLE: RecorderState = {
  session: null,
  coordinates: [],
  currentPosition: null,
  wasRecovered: false,
};

/** How well the phone is delivering locations. */
const NO_SAMPLES = {
  count: 0,
  accuracyTotal: 0,
  accuracyCount: 0,
  longestGapMs: 0,
  lastTimestamp: null as number | null,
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
  /** Covers the time since the recording was started or last resumed. */
  private watch: HikeWatch;
  /**
   * Set while the recording is stopped at the end of the hike, and not when they noticed. What came
   * after it is kept until they save, so that they can still resume.
   */
  private ended: RecordedHikeEnd | null = null;
  private samples = NO_SAMPLES;
  private batteryAtStart: Promise<number | null> = Promise.resolve(null);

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
    this.now = deps.now ?? (() => Date.now());
    this.track = new TrackProcessor({ terrainHeightAt: deps.terrainHeightAt });
    this.watch = new HikeWatch(deps.distanceToTrail);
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
    this.watch = this.watchAgain(session, coordinates);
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
    this.deps.track('recording_recovered', {
      status: session.status,
      minutes_since_activity: Math.round((this.now() - session.lastActivityAt) / 60000),
    });

    if (session.status === 'paused') {
      if (session.leftOnMs > 0) {
        this.ended = { time: session.lastActivityAt, reason: null };
        this.setState({ ...this.state });
      }
      if (isTracking) await this.deps.tracker.stopTracking();
    } else if (this.now() - session.lastActivityAt > MAX_RECOVERY_GAP_MS) {
      await this.stopAt(session.lastActivityAt, 'stale');
    } else {
      this.remindIfStill();
    }
  }

  /** Goes through the route again, to know what the watch knew before the app was closed. */
  private watchAgain(session: RecordingSession, coordinates: Coordinate[]): HikeWatch {
    const { stretchStartedAt, stillHiking } = session;
    let watch = new HikeWatch(this.deps.distanceToTrail);
    const steps = coordinates.map((point) => ({
      time: point.timestamp,
      run: () => watch.add(point),
    }));
    const insert = (time: number | null, run: () => void) => {
      if (time === null) return;
      const next = steps.findIndex((step) => step.time >= time);
      steps.splice(next < 0 ? steps.length : next, 0, { time, run });
    };
    insert(stretchStartedAt, () => {
      watch = new HikeWatch(this.deps.distanceToTrail, watch.hasHiked);
    });
    if (stillHiking) {
      const { at, reason } = stillHiking;
      insert(at, () => watch.dismiss(at, reason === 'drove'));
    }
    for (const step of steps) step.run();
    if (session.droveAt !== null) watch.resumeDrive(session.droveAt);
    return watch;
  }

  /** Nobody has finished a hike that hasn't begun. */
  private remindIfStill() {
    const { arrivedAt, hasHiked } = this.watch;
    if (hasHiked) void this.deps.reminders.remindIfStill(arrivedAt ?? this.now());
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
        if (!(await this.deps.tracker.startTracking())) {
          await this.stopAt(session.lastActivityAt, 'tracking-failed');
        }
      }
      return true;
    });
  }

  /**
   * Call this once notifications are allowed. Android threw away the one that shows the recording
   * if it was posted before that, and only posts it again along with new location updates.
   */
  repostNotification(): Promise<void> {
    return this.exclusive(async () => {
      if (this.state.session?.status === 'recording') await this.deps.tracker.startTracking();
    });
  }

  start(): Promise<StartResult> {
    return this.exclusive(async () => {
      if (this.state.session) return 'started';
      if (!(await this.deps.tracker.requestLocationPermission())) return 'permission-denied';
      if (!(await this.deps.tracker.startTracking())) return 'tracking-failed';

      const now = this.now();
      this.track = new TrackProcessor({ terrainHeightAt: this.deps.terrainHeightAt });
      this.watch = new HikeWatch(this.deps.distanceToTrail);
      this.ended = null;
      this.samples = NO_SAMPLES;
      this.batteryAtStart = this.readBattery();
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
          leftOnMs: 0,
          droveAt: null,
          stillHiking: null,
        },
      });
      this.deps.track('recording_started');
      await this.save();
      return 'started';
    });
  }

  pause(): Promise<void> {
    return this.exclusive(() => this.pauseAt(this.now(), 'user'));
  }

  /** They have finished the hike, so the recording stops where it ended. */
  endHike(): Promise<void> {
    return this.exclusive(() => this.stopAt(this.now(), 'hike-ended'));
  }

  /** Stops at this time, or when the hike ended if that was before it. */
  private async stopAt(time: number, reason?: PauseReason): Promise<void> {
    if (this.state.session?.status !== 'recording') return;
    const end = this.findHikeEnd(time);
    if (end && end.time < time) {
      this.ended = end;
      this.updateSession({ leftOnMs: time - end.time });
      await this.pauseAt(end.time, reason);
    } else {
      this.ended = null;
      await this.pauseAt(time, reason);
    }
  }

  /** Leave out the reason when pausing is only a step in finishing the recording. */
  private async pauseAt(time: number, reason?: PauseReason): Promise<void> {
    const { session } = this.state;
    if (session?.status !== 'recording') return;

    const stretchMs = time - (session.stretchStartedAt ?? time);
    this.updateSession({
      status: 'paused',
      accumulatedMs: session.accumulatedMs + Math.max(0, stretchMs),
      stretchStartedAt: null,
      lastActivityAt: time,
    });
    if (reason) this.deps.track('recording_paused', { reason });
    void this.deps.reminders.cancelReminders();
    await Promise.all([this.save(), this.deps.tracker.stopTracking()]);
  }

  /** Returns false if location updates could not be started. */
  resume(): Promise<boolean> {
    return this.exclusive(async () => {
      if (this.state.session?.status !== 'paused') return true;
      if (!(await this.deps.tracker.startTracking())) return false;

      // Continue from the last recorded point, so that moving while paused isn't seen as a GPS jump.
      this.track.resume(this.state.coordinates.at(-1));
      this.watch = new HikeWatch(this.deps.distanceToTrail, this.watch.hasHiked);
      this.samples = { ...this.samples, lastTimestamp: null };
      const now = this.now();
      const accumulatedMs = this.state.session.accumulatedMs + this.state.session.leftOnMs;
      this.ended = null;
      this.updateSession({
        status: 'recording',
        accumulatedMs,
        stretchStartedAt: now,
        lastActivityAt: now,
        leftOnMs: 0,
        droveAt: null,
      });
      this.deps.track('recording_resumed');
      this.remindIfStill();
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
      this.countSample(sample);
      const result = this.track.process(sample);
      currentPosition = result.displayCoordinate ?? currentPosition;
      if (result.recordedCoordinate) added.push(result.recordedCoordinate);
      ({ distance, elevationGain } = result);
    }
    // Phones can start with an old location, from while the recording was paused.
    const { stretchStartedAt } = session;
    this.watchForEnd(samples.filter(({ timestamp }) => timestamp >= (stretchStartedAt ?? 0)));

    const { droveAt } = this.watch;
    if (added.length === 0) {
      this.setState({
        ...this.state,
        session: { ...session, distance, elevationGain, droveAt },
        currentPosition,
      });
      if (droveAt !== session.droveAt) await this.save();
      return;
    }
    this.setState({
      ...this.state,
      session: { ...session, distance, elevationGain, droveAt, lastActivityAt: this.now() },
      coordinates: [...this.state.coordinates, ...added],
      currentPosition,
    });
    await this.save();
  };

  private watchForEnd(samples: LocationSample[]) {
    const hadDriven = this.watch.droveAt !== null;
    for (const sample of samples) this.watch.add(sample);
    if (this.watch.droveAt !== null && !hadDriven) {
      this.deps.track('drive_noticed');
      void this.deps.reminders.remindAfterDriving();
    }
    this.remindIfStill();
  }

  /**
   * When the hike ended, if the recording went on for long after it. While recording, that is only
   * how it looks. Once stopped, the recording ends there.
   */
  getHikeEnd(): RecordedHikeEnd | null {
    if (this.state.session?.status === 'recording') return this.findHikeEnd(this.now());
    return this.ended;
  }

  private findHikeEnd(now: number): HikeEnd | null {
    const { coordinates } = this.state;
    const end = this.watch.getEnd(now);
    // Without a route before it, there would be nothing left to save.
    const second = coordinates[1];
    return end && second && second.timestamp <= end.time ? end : null;
  }

  /** They are still hiking, so the hike's end was wrong. */
  keepRecording() {
    if (this.state.session?.status !== 'recording') return;
    const now = this.now();
    const end = this.findHikeEnd(now);
    if (!end) return;
    this.watch.dismiss(now);
    this.deps.track('hike_end_dismissed', { reason: end.reason });
    void this.deps.reminders.cancelReminders();
    this.remindIfStill();
    this.updateSession({ droveAt: null, stillHiking: { at: now, reason: end.reason } });
    void this.save();
  }

  /** What the recording would be if it had been stopped at this time, since it last resumed. */
  getRouteUntil(time: number): FinishedRoute | null {
    const { session } = this.state;
    if (!session) return null;
    const coordinates = this.state.coordinates.filter(({ timestamp }) => timestamp <= time);
    const elapsedMs =
      session.stretchStartedAt === null
        ? session.accumulatedMs - (session.lastActivityAt - time)
        : session.accumulatedMs + (time - session.stretchStartedAt);
    const measured = measureRoute(coordinates, this.deps.terrainHeightAt);
    return {
      coordinates,
      startedAt: session.startedAt,
      stats: {
        // Measuring again can come out slightly higher.
        distance: Math.min(measured.distance, session.distance),
        elevationGain: Math.min(measured.elevationGain, session.elevationGain),
        elapsedTime: Math.floor(Math.max(0, elapsedMs) / 1000),
      },
    };
  }

  /**
   * Saves the recording, leaving out everything after the end of the hike. If this rejects, the whole
   * recording is still here and can be saved again.
   */
  finish(name: string): Promise<FinishedRoute> {
    return this.exclusive(async () => {
      await this.stopAt(this.now());
      const { session } = this.state;
      if (!session) throw new Error('There is no recording to save');
      const { ended } = this;
      const trimmed = ended && this.getRouteUntil(ended.time);

      await this.inOrder(async () => {
        await this.writeProgress();
        const store = await this.deps.openStore();
        await store.finishSession(
          session.id,
          name,
          trimmed ? { stats: trimmed.stats, pointCount: trimmed.coordinates.length } : undefined
        );
      });
      if (ended && trimmed) {
        this.deps.track('recording_trimmed', {
          reason: ended.reason,
          removed_s: Math.round(session.leftOnMs / 1000),
          removed_m: Math.round(session.distance - trimmed.stats.distance),
        });
      }
      this.reportEnd('recording_saved', session, trimmed ?? undefined);
      const whole = this.clear();
      return trimmed ?? whole;
    });
  }

  /**
   * Throws the recording away. If this rejects, the recording is still here. The route it returns
   * is uploaded, so it leaves out the drive home.
   */
  discard(): Promise<FinishedRoute | null> {
    return this.exclusive(async () => {
      await this.stopAt(this.now());
      const { session } = this.state;
      if (!session) return null;

      await this.inOrder(async () => {
        await (await this.deps.openStore()).deleteRecording(session.id);
      });
      this.reportEnd('recording_discarded', session);
      const trimmed = this.ended && this.getRouteUntil(this.ended.time);
      const whole = this.clear();
      return trimmed ?? whole;
    });
  }

  private clear(): FinishedRoute {
    const { session, coordinates } = this.state;
    if (!session) throw new Error('There is no recording to clear');
    this.ended = null;
    this.setState(IDLE);
    return {
      coordinates,
      startedAt: session.startedAt,
      stats: this.getStats(session),
    };
  }

  private getStats(session: RecordingSession): RecordingStats {
    return {
      distance: session.distance,
      elevationGain: session.elevationGain,
      elapsedTime: getElapsedSeconds(session, this.now()),
    };
  }

  private countSample({ accuracy, timestamp }: LocationSample) {
    const { count, accuracyTotal, accuracyCount, longestGapMs, lastTimestamp } = this.samples;
    this.samples = {
      count: count + 1,
      accuracyTotal: accuracyTotal + (accuracy ?? 0),
      accuracyCount: accuracyCount + (accuracy === null ? 0 : 1),
      longestGapMs: Math.max(longestGapMs, timestamp - (lastTimestamp ?? timestamp)),
      lastTimestamp: timestamp,
    };
  }

  /** Never rejects. */
  private async readBattery(): Promise<number | null> {
    try {
      return (await this.deps.getBatteryLevel?.()) ?? null;
    } catch {
      return null;
    }
  }

  /** Doesn't wait for the battery level, because the user is waiting for their recording. */
  private reportEnd(
    event: 'recording_saved' | 'recording_discarded',
    session: RecordingSession,
    saved: Pick<FinishedRoute, 'stats' | 'coordinates'> = {
      stats: this.getStats(session),
      coordinates: this.state.coordinates,
    }
  ) {
    const properties = this.describe(saved);
    void Promise.all([this.batteryAtStart, this.readBattery()]).then(([before, after]) => {
      const used = before === null || after === null ? null : Math.round((before - after) * 100);
      this.deps.track(event, { ...properties, battery_used_percent: used });
    });
  }

  private describe({
    stats,
    coordinates,
  }: Pick<FinishedRoute, 'stats' | 'coordinates'>): Omit<
    RecordingProperties,
    'battery_used_percent'
  > {
    const { count, accuracyTotal, accuracyCount, longestGapMs } = this.samples;
    return {
      ...toRouteProperties(stats),
      point_count: coordinates.length,
      sample_count: count,
      average_accuracy_m: accuracyCount > 0 ? Math.round(accuracyTotal / accuracyCount) : null,
      longest_gap_s: Math.round(longestGapMs / 1000),
      was_recovered: this.state.wasRecovered,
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
