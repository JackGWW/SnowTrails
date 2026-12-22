import { sampleAt, START_TIME } from '../test/fixtures';
import { GPSFilter } from './GPSFilter';

const at = (meters: number, seconds: number, changes = {}) => ({
  ...sampleAt(meters, START_TIME + seconds * 1000),
  ...changes,
});

test('records steady movement', () => {
  const filter = new GPSFilter();
  const recorded = [0, 1, 2, 3, 4].map(
    (i) => filter.processSample(at(i * 10, i * 5)).recordedCoordinate
  );
  expect(recorded.every((c) => c !== null)).toBe(true);
});

test('ignores inaccurate fixes, even for display', () => {
  const filter = new GPSFilter();
  const { displayCoordinate } = filter.processSample(at(0, 0));
  expect(filter.processSample(at(20, 5, { accuracy: 40 }))).toEqual({
    displayCoordinate,
    recordedCoordinate: null,
  });
});

test('does not record impossible jumps', () => {
  const filter = new GPSFilter();
  filter.processSample(at(0, 0));
  expect(filter.processSample(at(500, 5)).recordedCoordinate).toBeNull();
});

test('waits for a good fix before starting the route', () => {
  const filter = new GPSFilter();
  expect(filter.processSample(at(0, 0, { accuracy: 20 })).recordedCoordinate).toBeNull();
  // The position jumps as the GPS settles, so the first guess is dropped.
  const { recordedCoordinate } = filter.processSample(at(100, 5));
  expect(recordedCoordinate?.timestamp).toBe(START_TIME + 5000);
});

test('continues from the anchor after a long pause without seeing a jump', () => {
  const filter = new GPSFilter();
  const { recordedCoordinate: anchor } = filter.processSample(at(0, 0));
  filter.reset(anchor);
  expect(filter.processSample(at(300, 3600)).recordedCoordinate).not.toBeNull();
});
