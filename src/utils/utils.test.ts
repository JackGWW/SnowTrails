import { coordinateAt, START_TIME } from '../test/fixtures';
import { formatDistance, formatDuration, formatElevation, formatTime } from './formatters';
import { bearingBetween, distanceBetween, getBoundsFromCoordinates } from './geo';
import { generateGPX } from './gpxConverter';
import { isWithinMapBounds } from './mapConfig';
import { generateRecordingName } from './recordingNameGenerator';
import { clampOffset, getFitScale } from './zoom';

jest.mock('expo-application', () => ({ nativeApplicationVersion: '9.9.9' }));
jest.mock('expo-device', () => ({ osName: 'iOS', osVersion: '<27>' }));

test('formats values for display', () => {
  expect(formatTime(65)).toBe('1:05');
  expect(formatTime(3661)).toBe('1:01:01');
  expect(formatDuration(65)).toBe('00:01:05');
  expect(formatDistance(1250)).toBe('1.3');
  expect(formatElevation(12.4)).toBe('12');
});

test('measures distance and bearing', () => {
  expect(distanceBetween(coordinateAt(0), coordinateAt(100))).toBeCloseTo(100, 1);
  expect(bearingBetween(coordinateAt(0), coordinateAt(100))).toBeCloseTo(0, 5);
  expect(bearingBetween(coordinateAt(100), coordinateAt(0))).toBeCloseTo(180, 5);
});

test('finds the bounds of a route', () => {
  expect(getBoundsFromCoordinates([])).toBeNull();
  const points = [
    { latitude: 2, longitude: -5 },
    { latitude: 1, longitude: -4 },
  ];
  expect(getBoundsFromCoordinates(points)).toEqual({ northEast: [-4, 2], southWest: [-5, 1] });
});

test('knows which positions are on the trail map', () => {
  expect(isWithinMapBounds({ latitude: 44.5, longitude: -80.35 })).toBe(true);
  expect(isWithinMapBounds({ latitude: 43.65, longitude: -79.38 })).toBe(false);
});

test.each([
  [4, 'Night'],
  [5, 'Morning'],
  [12, 'Afternoon'],
  [17, 'Evening'],
  [0, 'Night'],
])('names a recording started at %i:00 "%s Snowshoe"', (hour, name) => {
  expect(generateRecordingName(new Date(2026, 0, 10, hour).getTime())).toBe(`${name} Snowshoe`);
});

test('writes GPX with the start time, escaped device details and optional fields', () => {
  const gpx = generateGPX(
    [coordinateAt(0), { ...coordinateAt(10), altitude: null, rawAltitude: 264, speed: -1 }],
    { distance: 1500, elevationGain: 20, elapsedTime: 60, timestamp: START_TIME }
  );
  expect(gpx).toContain('<time>2026-01-10T15:00:00.000Z</time>');
  expect(gpx).toContain('Distance: 1.5km, Elevation: 20m, Duration: 00:01:00');
  expect(gpx).toContain('<st:device>iOS &lt;27&gt;</st:device>');
  expect(gpx.match(/<trkpt /g)).toHaveLength(2);
  expect(gpx.match(/<ele>/g)).toHaveLength(1);
  expect(gpx.match(/<st:rawEle>264.0<\/st:rawEle>/g)).toHaveLength(1);
  expect(gpx).toContain('<st:speed>0.00</st:speed>');
});

test('keeps a zoomed map on screen', () => {
  expect(getFitScale(800, 500, 400, 800)).toBe(0.5);
  expect(getFitScale(800, 500, 1600, 1600)).toBe(1);
  expect(getFitScale(800, 500, 0, 0)).toBe(1);
  expect(clampOffset(999, 800, 400)).toBe(200);
  expect(clampOffset(-999, 800, 400)).toBe(-200);
  expect(clampOffset(50, 300, 400)).toBe(0);
});
