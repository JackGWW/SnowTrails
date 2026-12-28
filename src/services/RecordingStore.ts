import { openDatabaseAsync, type SQLiteDatabase } from 'expo-sqlite';
import type {
  Coordinate,
  LatLng,
  Recording,
  RecordingSession,
  RecordingStats,
  RecordingSummary,
} from '../types';

/**
 * Recordings live in one table whether they are in progress or saved, and each GPS point is a row
 * of its own. A recording is therefore on disk as it happens, and saving it only changes its status.
 */
const MIGRATIONS = [
  `CREATE TABLE recordings (
     id TEXT PRIMARY KEY NOT NULL,
     status TEXT NOT NULL CHECK (status IN ('recording', 'paused', 'saved')),
     name TEXT NOT NULL DEFAULT '',
     started_at INTEGER NOT NULL,
     distance REAL NOT NULL,
     elevation_gain REAL NOT NULL,
     accumulated_ms INTEGER NOT NULL,
     stretch_started_at INTEGER,
     last_activity_at INTEGER NOT NULL
   );
   CREATE TABLE points (
     recording_id TEXT NOT NULL,
     seq INTEGER NOT NULL,
     latitude REAL NOT NULL,
     longitude REAL NOT NULL,
     altitude REAL,
     accuracy REAL,
     vertical_accuracy REAL,
     speed REAL,
     heading REAL,
     timestamp INTEGER NOT NULL,
     PRIMARY KEY (recording_id, seq)
   ) WITHOUT ROWID;`,
  `ALTER TABLE points ADD COLUMN raw_altitude REAL;`,
  `ALTER TABLE recordings ADD COLUMN left_on_ms INTEGER NOT NULL DEFAULT 0;
   ALTER TABLE recordings ADD COLUMN drove_at INTEGER;
   ALTER TABLE recordings ADD COLUMN still_hiking_at INTEGER;
   ALTER TABLE recordings ADD COLUMN still_hiking_reason TEXT;`,
];

/** Each call to SQLite is slow, and importing old recordings adds thousands of points at once. */
const POINTS_PER_INSERT = 200;

const PREVIEW_POINTS = 80;

interface RecordingRow {
  id: string;
  status: 'recording' | 'paused' | 'saved';
  name: string;
  started_at: number;
  distance: number;
  elevation_gain: number;
  accumulated_ms: number;
  stretch_started_at: number | null;
  last_activity_at: number;
  left_on_ms: number;
  drove_at: number | null;
  still_hiking_at: number | null;
  still_hiking_reason: 'still' | 'drove' | null;
}

const toSummary = (row: RecordingRow): RecordingSummary => ({
  id: row.id,
  name: row.name,
  date: row.started_at,
  stats: {
    distance: row.distance,
    elevationGain: row.elevation_gain,
    elapsedTime: Math.floor(row.accumulated_ms / 1000),
  },
});

/** Every method rejects on failure. Callers decide what the user should see. */
export class RecordingStore {
  private lastWrite: Promise<unknown> = Promise.resolve();

  private constructor(private readonly db: SQLiteDatabase) {}

  static async open(name = 'recordings.db'): Promise<RecordingStore> {
    const db = await openDatabaseAsync(name);
    await db.execAsync('PRAGMA journal_mode = WAL');

    const version = await db.getFirstAsync<{ user_version: number }>('PRAGMA user_version');
    for (let v = version?.user_version ?? 0; v < MIGRATIONS.length; v++) {
      await db.withTransactionAsync(async () => {
        await db.execAsync(MIGRATIONS[v]!);
        await db.execAsync(`PRAGMA user_version = ${v + 1}`);
      });
    }
    return new RecordingStore(db);
  }

  /** Runs writes one at a time, because expo-sqlite transactions share a single connection. */
  private write(task: () => Promise<void>): Promise<void> {
    const result = this.lastWrite.then(() => this.db.withTransactionAsync(task));
    this.lastWrite = result.catch(() => {});
    return result;
  }

  async listRecordings(): Promise<RecordingSummary[]> {
    const rows = await this.db.getAllAsync<RecordingRow>(
      `SELECT * FROM recordings WHERE status = 'saved' ORDER BY started_at DESC`
    );
    return rows.map(toSummary);
  }

  async getRecording(id: string): Promise<Recording | null> {
    const row = await this.db.getFirstAsync<RecordingRow>(
      `SELECT * FROM recordings WHERE id = ? AND status = 'saved'`,
      id
    );
    return row && { ...toSummary(row), coordinates: await this.getPoints(id) };
  }

  /** A route thinned out to roughly PREVIEW_POINTS points, always including both ends. */
  getRoutePreview(id: string): Promise<LatLng[]> {
    return this.db.getAllAsync<LatLng>(
      `WITH route AS (
         SELECT MAX(seq) AS last FROM points WHERE recording_id = ?
       )
       SELECT latitude, longitude FROM points, route
       WHERE recording_id = ? AND (seq % MAX(1, last / ${PREVIEW_POINTS}) = 0 OR seq = last)
       ORDER BY seq`,
      id,
      id
    );
  }

  /** Removes a recording and its route, whether or not it was saved. */
  deleteRecording(id: string): Promise<void> {
    return this.write(async () => {
      await this.db.runAsync('DELETE FROM points WHERE recording_id = ?', id);
      await this.db.runAsync('DELETE FROM recordings WHERE id = ?', id);
    });
  }

  /** The recording that was in progress when the app last ran, if there was one. */
  async loadSession(): Promise<{ session: RecordingSession; coordinates: Coordinate[] } | null> {
    const row = await this.db.getFirstAsync<RecordingRow>(
      `SELECT * FROM recordings WHERE status != 'saved' ORDER BY last_activity_at DESC LIMIT 1`
    );
    if (!row) return null;
    return {
      session: {
        id: row.id,
        status: row.status === 'recording' ? 'recording' : 'paused',
        startedAt: row.started_at,
        distance: row.distance,
        elevationGain: row.elevation_gain,
        accumulatedMs: row.accumulated_ms,
        stretchStartedAt: row.stretch_started_at,
        lastActivityAt: row.last_activity_at,
        leftOnMs: row.left_on_ms,
        droveAt: row.drove_at,
        stillHiking:
          row.still_hiking_at !== null && row.still_hiking_reason !== null
            ? { at: row.still_hiking_at, reason: row.still_hiking_reason }
            : null,
      },
      coordinates: await this.getPoints(row.id),
    };
  }

  /** Writes the session's current state along with any points added since the last call. */
  saveProgress(
    session: RecordingSession,
    newPoints: Coordinate[],
    firstIndex: number
  ): Promise<void> {
    return this.write(async () => {
      await this.db.runAsync(
        `INSERT INTO recordings (id, status, started_at, distance, elevation_gain, accumulated_ms,
                                 stretch_started_at, last_activity_at, left_on_ms,
                                 drove_at, still_hiking_at, still_hiking_reason)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO UPDATE SET
           status = excluded.status,
           distance = excluded.distance,
           elevation_gain = excluded.elevation_gain,
           accumulated_ms = excluded.accumulated_ms,
           stretch_started_at = excluded.stretch_started_at,
           last_activity_at = excluded.last_activity_at,
           left_on_ms = excluded.left_on_ms,
           drove_at = excluded.drove_at,
           still_hiking_at = excluded.still_hiking_at,
           still_hiking_reason = excluded.still_hiking_reason`,
        session.id,
        session.status,
        session.startedAt,
        session.distance,
        session.elevationGain,
        session.accumulatedMs,
        session.stretchStartedAt,
        session.lastActivityAt,
        session.leftOnMs,
        session.droveAt,
        session.stillHiking?.at ?? null,
        session.stillHiking?.reason ?? null
      );
      await this.insertPoints(session.id, newPoints, firstIndex);
    });
  }

  /** Turns the session into a saved recording, or only its first points if `trimTo` is given. */
  finishSession(
    id: string,
    name: string,
    trimTo?: { stats: RecordingStats; pointCount: number }
  ): Promise<void> {
    return this.write(async () => {
      if (trimTo) {
        const { stats, pointCount } = trimTo;
        await this.db.runAsync(
          `UPDATE recordings SET distance = ?, elevation_gain = ?, accumulated_ms = ? WHERE id = ?`,
          stats.distance,
          stats.elevationGain,
          stats.elapsedTime * 1000,
          id
        );
        await this.db.runAsync(
          'DELETE FROM points WHERE recording_id = ? AND seq >= ?',
          id,
          pointCount
        );
      }
      const { changes } = await this.db.runAsync(
        `UPDATE recordings SET status = 'saved', name = ?, stretch_started_at = NULL WHERE id = ?`,
        name,
        id
      );
      if (changes !== 1) throw new Error(`No recording to save with id ${id}`);
    });
  }

  /** Adds an already finished recording. Does nothing if it is already here. */
  importRecording(recording: Recording): Promise<void> {
    return this.write(async () => {
      const { id, name, date, stats, coordinates } = recording;
      const { changes } = await this.db.runAsync(
        `INSERT INTO recordings (id, status, name, started_at, distance, elevation_gain,
                                 accumulated_ms, last_activity_at)
         VALUES (?, 'saved', ?, ?, ?, ?, ?, ?)
         ON CONFLICT (id) DO NOTHING`,
        id,
        name,
        date,
        stats.distance,
        stats.elevationGain,
        stats.elapsedTime * 1000,
        date
      );
      if (changes === 1) await this.insertPoints(id, coordinates, 0);
    });
  }

  private getPoints(recordingId: string): Promise<Coordinate[]> {
    return this.db.getAllAsync<Coordinate>(
      `SELECT latitude, longitude, altitude, accuracy, vertical_accuracy AS verticalAccuracy,
              speed, heading, timestamp, raw_altitude AS rawAltitude
       FROM points WHERE recording_id = ? ORDER BY seq`,
      recordingId
    );
  }

  private async insertPoints(recordingId: string, points: Coordinate[], firstIndex: number) {
    for (let start = 0; start < points.length; start += POINTS_PER_INSERT) {
      const batch = points.slice(start, start + POINTS_PER_INSERT);
      await this.db.runAsync(
        `INSERT OR REPLACE INTO points (recording_id, seq, latitude, longitude, altitude, accuracy,
                                        vertical_accuracy, speed, heading, timestamp,
                                        raw_altitude)
         VALUES ${batch.map(() => '(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').join(', ')}`,
        ...batch.flatMap((p, i) => [
          recordingId,
          firstIndex + start + i,
          p.latitude,
          p.longitude,
          p.altitude,
          p.accuracy,
          p.verticalAccuracy,
          p.speed,
          p.heading,
          p.timestamp,
          p.rawAltitude,
        ])
      );
    }
  }
}
