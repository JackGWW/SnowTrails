import type { RecordingSession, RecordingStats } from '../types';
import { START_TIME } from '../test/fixtures';
import type { RecordedHikeEnd } from './Recorder';
import { type HikeCard, keepCardUpdated } from './RecordingCard';

const SECOND = 1000;
const MINUTE = 60 * SECOND;

const session: RecordingSession = {
  id: 'hike',
  status: 'recording',
  startedAt: START_TIME,
  distance: 0,
  elevationGain: 0,
  accumulatedMs: 0,
  stretchStartedAt: START_TIME,
  lastActivityAt: START_TIME,
  leftOnMs: 0,
  droveAt: null,
  stillHiking: null,
};

async function openApp(restored: RecordingSession | null = null) {
  let notify = () => {};
  let markReady = () => {};
  const app = {
    now: START_TIME,
    session: restored,
    end: null as RecordedHikeEnd | null,
    statsAtEnd: null as RecordingStats | null,
    /** What the lock screen was told. */
    calls: [] as (HikeCard | 'hide')[],
    errors: [] as string[],
    failure: null as Error | null,
    ready: async () => {
      markReady();
      await settle();
    },
    async change(changes: Partial<RecordingSession> | null, afterMs = 0) {
      app.now += afterMs;
      app.session = changes && { ...(app.session ?? session), ...changes };
      notify();
      await settle();
    },
  };
  const card = keepCardUpdated({
    recorder: {
      ready: new Promise<void>((resolve) => (markReady = resolve)),
      subscribe: (onChange) => {
        notify = onChange;
        return () => {};
      },
      getState: () => ({
        session: app.session,
        coordinates: [],
        currentPosition: null,
        wasRecovered: false,
      }),
      getHikeEnd: () => app.end,
      getRouteUntil: () =>
        app.statsAtEnd && { coordinates: [], startedAt: START_TIME, stats: app.statsAtEnd },
    },
    system: {
      show: async (card) => {
        app.calls.push(card);
        if (app.failure) throw app.failure;
      },
      hide: async () => {
        app.calls.push('hide');
        if (app.failure) throw app.failure;
      },
    },
    reportError: (_error, operation) => app.errors.push(operation),
    now: () => app.now,
  });
  await settle();
  return Object.assign(app, {
    async refresh() {
      card.refresh();
      await settle();
    },
  });
}

const settle = () => new Promise(setImmediate);

test('shows a recording from start to finish', async () => {
  const app = await openApp();
  await app.ready();
  app.calls = [];

  await app.change({});
  expect(app.calls).toEqual([
    {
      isRecording: true,
      status: 'Recording',
      distance: '0.0',
      climb: '0',
      time: '0:00',
      countsFrom: START_TIME,
    },
  ]);

  await app.change({ distance: 3210, elevationGain: 185.6 }, 65 * MINUTE);
  expect(app.calls.at(-1)).toMatchObject({ distance: '3.2', climb: '186', time: '1:05:00' });

  await app.change({ status: 'paused', accumulatedMs: 65 * MINUTE, stretchStartedAt: null });
  expect(app.calls.at(-1)).toMatchObject({ isRecording: false, status: 'Paused', time: '1:05:00' });

  // The time on the card leaves out the break.
  await app.change({ status: 'recording', stretchStartedAt: app.now + 10 * MINUTE }, 10 * MINUTE);
  expect(app.calls.at(-1)).toMatchObject({
    status: 'Recording',
    countsFrom: START_TIME + 10 * MINUTE,
  });

  await app.change(null);
  expect(app.calls.at(-1)).toBe('hide');
});

test('waits for an unfinished recording to be read', async () => {
  const app = await openApp(session);
  expect(app.calls).toEqual([]);
  await app.ready();
  expect(app.calls).toEqual([expect.objectContaining({ status: 'Recording' })]);
});

test('removes a card that was left behind', async () => {
  const app = await openApp();
  await app.ready();
  expect(app.calls).toEqual(['hide']);
});

test('goes easy on the battery', async () => {
  const app = await openApp(session);
  await app.ready();
  app.calls = [];

  await app.change({ elevationGain: 3 }, 2 * SECOND);
  expect(app.calls).toHaveLength(0);
  await app.change({ elevationGain: 4 }, 8 * SECOND);
  expect(app.calls).toHaveLength(1);

  // Standing still, it only says now and then that it is still recording.
  for (let i = 0; i < 60; i++) await app.change({}, SECOND);
  expect(app.calls).toHaveLength(3);
});

test('shows a pause right away', async () => {
  const app = await openApp(session);
  await app.ready();
  await app.change({ status: 'paused', stretchStartedAt: null }, SECOND);
  expect(app.calls.at(-1)).toMatchObject({ status: 'Paused' });
});

test('leaves out the drive home once the hike has ended', async () => {
  const app = await openApp({ ...session, distance: 40_000, elevationGain: 900 });
  app.end = { time: START_TIME + 60 * MINUTE, reason: 'drove' };
  app.statsAtEnd = { distance: 5000, elevationGain: 200, elapsedTime: 3600 };
  await app.ready();
  // Until they say so, that is only a guess.
  expect(app.calls.at(-1)).toMatchObject({ status: 'Recording', distance: '40.0' });

  await app.change({ status: 'paused', accumulatedMs: 60 * MINUTE, stretchStartedAt: null });
  expect(app.calls.at(-1)).toMatchObject({
    status: expect.stringMatching(/^Finished at /),
    distance: '5.0',
    climb: '200',
    time: '1:00:00',
  });
});

test('reports a failure once, and carries on', async () => {
  const app = await openApp(session);
  app.failure = new Error('No card');
  await app.ready();
  await app.change({}, MINUTE);
  expect(app.errors).toEqual(['show-card']);
  app.failure = null;
  await app.change(null);
  expect(app.calls.at(-1)).toBe('hide');
});

test('shows the card again when the phone may have lost it', async () => {
  const app = await openApp(session);
  await app.refresh();
  // Not before the recording has been read.
  expect(app.calls).toEqual([]);
  await app.ready();
  await app.refresh();
  expect(app.calls).toHaveLength(2);
  await app.change(null);
  await app.refresh();
  expect(app.calls.at(-1)).toBe('hide');
  expect(app.calls).toHaveLength(3);
});

test('tries again to remove a card', async () => {
  const app = await openApp(session);
  await app.ready();
  app.failure = new Error('Still there');
  await app.change(null);
  app.failure = null;
  app.calls = [];
  await app.refresh();
  expect(app.calls).toEqual(['hide']);
});
