import { METERS_PER_DEGREE } from '../utils/geo';
import { OffRouteWatch } from './OffRouteWatch';

/** A route that runs along the equator, and someone who walks north from it. */
function createWatch() {
  const watch = new OffRouteWatch();
  let time = Date.UTC(2026, 0, 10, 15);
  /** Goes from one distance to another in that many seconds. Returns what was news. */
  const walk = (
    from: number,
    to: number,
    seconds: number,
    { every = 5, accuracy = 5 as number | null } = {}
  ) => {
    const news: string[] = [];
    for (let t = 0; t < seconds; t += every) {
      time += every * 1000;
      const offset = from + ((to - from) * t) / seconds;
      const fix = {
        latitude: offset / METERS_PER_DEGREE,
        longitude: 0,
        timestamp: time,
        accuracy,
      };
      const result = watch.add(fix, offset);
      if (result) news.push(result);
    }
    return news;
  };
  const wait = (seconds: number) => {
    time += seconds * 1000;
  };
  walk(0, 0, 10);
  return { walk, wait };
}

test('tells someone who keeps walking away, after two minutes', () => {
  const { walk } = createWatch();
  expect(walk(0, 60, 60)).toEqual([]);
  expect(walk(60, 160, 110)).toEqual([]);
  expect(walk(160, 220, 60)).toEqual(['left']);
  expect(walk(220, 900, 700)).toEqual([]);
});

test('leaves out someone who turns back in time, or is on the way back', () => {
  const { walk } = createWatch();
  walk(0, 120, 120);
  expect(walk(120, 0, 120)).toEqual([]);

  const slow = createWatch();
  slow.walk(0, 170, 110);
  expect(slow.walk(170, 0, 170)).toEqual([]);
});

test('ignores jumps, poor fixes and drifting in one place', () => {
  const { walk } = createWatch();
  walk(0, 0, 60);
  // A jump that lasts, and wandering about there.
  expect(walk(200, 200, 60)).toEqual([]);
  expect(walk(0, 0, 60)).toEqual([]);
  for (let i = 0; i < 20; i++) expect(walk(i % 2 ? 70 : 110, i % 2 ? 110 : 70, 40)).toEqual([]);
  expect(walk(60, 400, 400, { accuracy: 80 })).toEqual([]);
});

test('needs new evidence after a long silence', () => {
  const { walk, wait } = createWatch();
  walk(0, 80, 80);
  wait(600);
  expect(walk(300, 400, 100)).toEqual([]);
  expect(walk(400, 460, 60)).toEqual(['left']);
});

test('ignores someone who was never on the route', () => {
  expect(new OffRouteWatch().add({ latitude: 0, longitude: 0, timestamp: 1, accuracy: 5 }, 0)).toBe(
    'back'
  );
  const watch = new OffRouteWatch();
  for (let i = 0; i < 100; i++) {
    const offset = 100 + i * 5;
    const fix = { latitude: offset / METERS_PER_DEGREE, longitude: 0, timestamp: i * 5000, accuracy: 5 };
    expect(watch.add(fix, offset)).toBeNull();
  }
});

test('ignores someone who drives home', () => {
  const { walk } = createWatch();
  walk(0, 20, 20);
  expect(walk(60, 6000, 500)).toEqual([]);
});

test('tells them again only if they were back on it for a while', () => {
  const { walk } = createWatch();
  walk(0, 300, 300);
  expect(walk(300, 0, 300)).toEqual(['back']);
  expect(walk(0, 300, 300)).toEqual([]);
  expect(walk(300, 0, 300)).toEqual(['back']);
  walk(0, 0, 240);
  expect(walk(0, 300, 300)).toEqual(['left']);
});
