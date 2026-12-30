import Storage from 'expo-sqlite/kv-store';
import type { Coordinate } from '../types';
import { getSuggestedRoute } from '../utils/trailNetwork';
import { buildWalk, getPointAt } from '../utils/walk';
import { guide, handleMapLocation } from './guide';
import { recorder } from './recording';
import { reportError } from './telemetry';

jest.mock('expo-sqlite/kv-store', () => {
  const values = new Map<string, string>();
  return {
    __esModule: true,
    default: {
      getItemSync: (key: string) => values.get(key) ?? null,
      setItemSync: (key: string, value: string) => values.set(key, value),
      removeItemSync: (key: string) => values.delete(key),
    },
  };
});
jest.mock('./recording', () => {
  let state = { session: null, coordinates: [], currentPosition: null, wasRecovered: false };
  let notify = () => {};
  return {
    recorder: {
      getState: () => state,
      subscribe: (onChange: () => void) => {
        notify = onChange;
      },
      change: (change: object) => {
        state = { ...state, ...change };
        notify();
      },
    },
  };
});
jest.mock('./hikeReminders', () => ({ notifyOffRoute: jest.fn(), clearOffRoute: jest.fn() }));
jest.mock('./telemetry', () => ({ track: jest.fn(), reportError: jest.fn() }));

const route = getSuggestedRoute('enchanted-forest-loop')!;
const walk = buildWalk(route.steps);
const at = (distance: number) => getPointAt(walk, distance) as Coordinate;
const setRecorder = (recorder as unknown as { change: (change: object) => void }).change;
const session = { status: 'recording' };
const getDistance = () => guide.getState().line!.progress.distance;

test('goes along with the recording, and ends with it', () => {
  setRecorder({ session, coordinates: [at(0)] });
  guide.followRoute({ route, isReversed: false });
  for (let distance = 0; distance <= 600; distance += 20) {
    setRecorder({ currentPosition: at(distance) });
  }
  expect(Math.abs(getDistance() - 600)).toBeLessThan(10);

  // The recorder's positions have been through the filter, and the map's haven't.
  handleMapLocation(at(300));
  expect(Math.abs(getDistance() - 600)).toBeLessThan(10);

  setRecorder({ session: null, coordinates: [], currentPosition: null });
  expect(guide.getState().line).toBeNull();
  handleMapLocation(at(300));
  expect(guide.getState().position).toEqual(at(300));
});

test('is there again when a recording is recovered', () => {
  Storage.setItemSync(
    'followed-route',
    JSON.stringify({ id: route.id, isReversed: false, distance: 1500 })
  );
  setRecorder({ session, wasRecovered: true });
  expect(getDistance()).toBe(1500);
  setRecorder({ session: null, wasRecovered: false });
});

test('never gets in the way of the recorder', () => {
  Storage.setItemSync('followed-route', 'not json');
  expect(() => setRecorder({ session, wasRecovered: true })).not.toThrow();
  expect(reportError).toHaveBeenCalled();
});
