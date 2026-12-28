import { sampleAt, START_TIME } from '../test/fixtures';
import { GPSFilter } from './GPSFilter';

const at = (meters: number, seconds: number, changes = {}) => ({
  ...sampleAt(meters, START_TIME + seconds * 1000),
  ...changes,
});

test('records steady movement', () => {
  const filter = new GPSFilter();
  const recorded = [0, 1, 2, 3, 4].map(
    (i) => filter.processSample(at(i * 10, i * 5)).isRoutePoint
  );
  expect(recorded).toEqual([true, true, true, true, true]);
});

test('ignores inaccurate fixes, even for display', () => {
  const filter = new GPSFilter();
  const { displayCoordinate } = filter.processSample(at(0, 0));
  expect(filter.processSample(at(20, 5, { accuracy: 40 }))).toEqual({
    displayCoordinate,
    acceptedCoordinate: null,
    isRoutePoint: false,
  });
});

test('ignores a position the phone marks as invalid', () => {
  const filter = new GPSFilter();
  filter.processSample(at(0, 0));
  expect(filter.processSample(at(5, 5, { accuracy: -1 })).acceptedCoordinate).toBeNull();
});

test('does not record impossible jumps', () => {
  const filter = new GPSFilter();
  filter.processSample(at(0, 0));
  expect(filter.processSample(at(500, 5)).acceptedCoordinate).toBeNull();
});

test('waits for a good fix before starting the route', () => {
  const filter = new GPSFilter();
  expect(filter.processSample(at(0, 0, { accuracy: 20 })).acceptedCoordinate).toBeNull();
  // The position jumps as the GPS settles, so the first guess is dropped.
  const { acceptedCoordinate } = filter.processSample(at(100, 5));
  expect(acceptedCoordinate?.timestamp).toBe(START_TIME + 5000);
  expect(acceptedCoordinate?.latitude).toBe(sampleAt(100, 0).latitude);
});

test('continues from the anchor after a long pause without seeing a jump', () => {
  const filter = new GPSFilter();
  const { acceptedCoordinate: anchor } = filter.processSample(at(0, 0));
  filter.reset(anchor);
  expect(filter.processSample(at(300, 3600)).acceptedCoordinate).not.toBeNull();
});

const poor = { accuracy: 20 };

test('ignores one bad fix after a gap, although its average speed is possible', () => {
  const filter = new GPSFilter();
  filter.processSample(at(0, 0));
  expect(filter.processSample(at(705, 77, poor)).acceptedCoordinate).toBeNull();
  // Another bad fix much later doesn't confirm it.
  expect(filter.processSample(at(720, 150, poor)).acceptedCoordinate).toBeNull();
  expect(filter.processSample(at(60, 160, poor)).acceptedCoordinate).not.toBeNull();
});

test('accepts a fast move across a gap once later fixes agree', () => {
  const filter = new GPSFilter();
  filter.processSample(at(0, 0));
  const accepted = Array.from(
    { length: 15 },
    (_, i) => filter.processSample(at(700 + i * 8, 77 + i, poor)).acceptedCoordinate !== null
  );
  expect(accepted.indexOf(true)).toBe(10);
  expect(accepted.slice(10)).toEqual([true, true, true, true, true]);
});

test.each([
  ['walking pace', at(600, 600, poor)],
  ['a fast move with good accuracy', at(705, 77)],
])('accepts %s across a gap straight away', (_name, sample) => {
  const filter = new GPSFilter();
  filter.processSample(at(0, 0));
  expect(filter.processSample(sample).acceptedCoordinate).not.toBeNull();
});
