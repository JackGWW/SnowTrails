import winterStyle from '../components/map/winterStyle.json';
import { coordinateAt, START_TIME } from '../test/fixtures';
import { isLightColor, mixColors } from './color';
import {
  formatDistance,
  formatDuration,
  formatElevation,
  formatLength,
  formatRecordingDate,
  formatTime,
} from './formatters';
import { bearingBetween, distanceBetween, getBoundsFromCoordinates } from './geo';
import { generateGPX } from './gpxConverter';
import { isWithinMapBounds } from './mapConfig';
import { generateRecordingName } from './recordingNameGenerator';
import { getHeights, getProfilePath, getProfilePoint, getRoutePath } from './routeShape';
import { allTrails, describeSteepness, getNearestTrail, getTrail } from './trails';
import { clampOffset, getFillScale, getFitScale } from './zoom';

jest.mock('expo-application', () => ({ nativeApplicationVersion: '9.9.9' }));
jest.mock('expo-device', () => ({ osName: 'iOS', osVersion: '<27>' }));

test('formats values for display', () => {
  expect(formatTime(65)).toBe('1:05');
  expect(formatTime(3661)).toBe('1:01:01');
  expect(formatDuration(65)).toBe('00:01:05');
  expect(formatDistance(1250)).toBe('1.3');
  expect(formatElevation(12.4)).toBe('12');
  expect(formatLength(893)).toEqual({ value: '893', unit: 'm' });
  expect(formatLength(1090)).toEqual({ value: '1.1', unit: 'km' });
});

test('dates a recording, with the year only when it is not this one', () => {
  const date = new Date(2026, 0, 5, 9, 30).getTime();
  // ICU versions differ in which kind of space they put before "AM".
  const format = (now: Date) => formatRecordingDate(date, now.getTime()).replace(/\s/g, ' ');
  expect(format(new Date(2026, 1, 1))).toBe('Monday, Jan 5 at 9:30 AM');
  expect(format(new Date(2027, 1, 1))).toBe('Jan 5, 2026 at 9:30 AM');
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

test('widens the bounds of a short route around its middle', () => {
  const bounds = getBoundsFromCoordinates([coordinateAt(0), coordinateAt(10)], 400)!;
  const [east, north] = bounds.northEast;
  const [west, south] = bounds.southWest;
  const corner = { latitude: south, longitude: west };
  expect(distanceBetween(corner, { latitude: north, longitude: west })).toBeCloseTo(400, 0);
  expect(distanceBetween(corner, { latitude: south, longitude: east })).toBeCloseTo(400, 0);
  expect((north + south) / 2).toBeCloseTo(coordinateAt(5).latitude, 8);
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
  expect(getFillScale(800, 500, 400, 800)).toBe(1.6);
  expect(getFillScale(800, 500, 0, 0)).toBe(1);
  expect(clampOffset(999, 800, 400)).toBe(200);
  expect(clampOffset(-999, 800, 400)).toBe(-200);
  expect(clampOffset(50, 300, 400)).toBe(0);
});

test('draws a route with the given heading pointing up', () => {
  const north = [coordinateAt(0), coordinateAt(100)];
  expect(getRoutePath(north, 100, 10, 0)).toBe('M50.0 90.0 L50.0 10.0');
  expect(getRoutePath(north, 100, 10, 180)).toBe('M50.0 10.0 L50.0 90.0');
  // Heading east, north is to the left.
  expect(getRoutePath(north, 100, 10, 90)).toBe('M90.0 50.0 L10.0 50.0');
});

test('draws nothing for a route without a shape', () => {
  expect(getRoutePath([], 100, 10, 0)).toBeNull();
  expect(getRoutePath([coordinateAt(0), coordinateAt(0)], 100, 10, 0)).toBeNull();
});

test('draws heights from the bottom up, without exaggerating flat ground', () => {
  expect(getProfilePath([100, 200], 50, 100, 0)).toBe('M0.0 100.0 L50.0 0.0');
  expect(getProfilePath([100, 104], 50, 100, 0)).toBe('M0.0 100.0 L50.0 90.0');
});

test('spaces heights evenly along a route, skipping points without one', () => {
  const at = (meters: number, altitude: number | null) => ({ ...coordinateAt(meters), altitude });
  const heights = getHeights([at(0, 100), at(10, 110), at(50, null), at(100, 200)], 3)!;
  expect(heights[0]).toBe(100);
  expect(heights[1]).toBeCloseTo(150, 1);
  expect(heights[2]).toBeCloseTo(200, 5);
  expect(getHeights([at(0, null), at(10, null)])).toBeNull();
  expect(getHeights([at(0, 100)])).toBeNull();
});

test('describes how steep a trail is', () => {
  const steep = { start: 0.1, end: 0.2, length: 60, grade: 31, isVerySteep: false, isDrop: false };
  const verySteep = { start: 0.5, end: 0.7, length: 120, grade: 42, isVerySteep: true, isDrop: false };
  expect(describeSteepness([])).toBe('No steep sections');
  expect(describeSteepness([steep])).toBe('Steep for 60 m, up to 31%');
  expect(describeSteepness([steep, verySteep])).toBe('Steep for 180 m, up to 42%');
});

test('finds a place on an elevation chart', () => {
  const heights = [100, 140, 180];
  // 80 m of height fills the 40 points between the edges.
  expect(getProfilePoint(0, heights, 200, 46, 3)).toEqual([0, 43]);
  expect(getProfilePoint(0.25, heights, 200, 46, 3)).toEqual([50, 33]);
  expect(getProfilePoint(1, heights, 200, 46, 3)).toEqual([200, 3]);
});

test('picks dark marks for light trail colours', () => {
  const lightColors = ['#F2B90C', '#EE7A12', '#18A9C2'];
  const darkColors = ['#33404D', '#2E8B57', '#2B63D9', '#D63FB0', '#D13030'];
  expect(lightColors.filter(isLightColor)).toEqual(lightColors);
  expect(darkColors.filter(isLightColor)).toEqual([]);
});

test('picks the trail closest to a tap, even far from the points that define it', () => {
  // The Georgian Trail is a long line with only four points.
  const [start, end] = allTrails.features.find(({ properties }) => properties.id === 'georgian-trail')!
    .geometry.coordinates;
  const between = {
    longitude: (start![0]! + end![0]!) / 2,
    latitude: (start![1]! + end![1]!) / 2,
  };
  const ids = ['alpine-express', 'georgian-trail', 'river-route'];
  expect(getNearestTrail(ids, between)?.id).toBe('georgian-trail');
  expect(getNearestTrail([], between)).toBeNull();
});

test('has details for every trail whose length is shown', () => {
  expect(getTrail('alpine-express')?.details).toBeTruthy();
  for (const { properties } of allTrails.features) {
    if (!properties.details) continue;
    const { climb, descent } = properties.details;
    expect(climb).toBeGreaterThanOrEqual(descent);
  }
});

test('has a hill to show every steep section on', () => {
  const steepTrails = allTrails.features.filter(({ properties }) => properties.steepSections.length);
  expect(steepTrails.length).toBeGreaterThan(0);
  for (const { properties } of steepTrails) {
    expect(properties.profile!.length).toBeGreaterThan(1);
    for (const { start, end, isDrop } of properties.steepSections) {
      expect(start).toBeGreaterThanOrEqual(0);
      expect(end).toBeGreaterThan(start);
      expect(end).toBeLessThanOrEqual(1);
      const heights = properties.profile!;
      const [startHeight, endHeight] = [start, end].map(
        (position) => heights[Math.round(position * (heights.length - 1))]!
      );
      expect(Math.sign(endHeight! - startHeight!) || (isDrop ? -1 : 1)).toBe(isDrop ? -1 : 1);
    }
  }
});

test('mixes colours', () => {
  expect(mixColors('#1254A8', '#0B3A78', 0)).toBe('#1254a8');
  expect(mixColors('#000000', '#FF8000', 0.5)).toBe('#804000');
  expect(mixColors('#1254A8', '#0B3A78', 1)).toBe('#0b3a78');
});

test('the map style draws the trails without a signal, because no source has to be looked up', () => {
  for (const source of Object.values(winterStyle.sources)) {
    expect(source).not.toHaveProperty('url');
    expect(source.tiles).toHaveLength(1);
  }
});
