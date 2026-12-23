import allTrails from '../../data/json/all_trails.json';
import parkTerrain from '../../data/json/park_terrain.json';
import { sampleAt, START_TIME } from '../test/fixtures';
import type { Coordinate, LocationSample } from '../types';
import { distanceBetween } from '../utils/geo';
import { createTerrainLookup, type TerrainLookup } from './TerrainModel';
import { TrackProcessor, type TrackResult } from './TrackProcessor';

const origin = sampleAt(0, START_TIME);
const metersNorth = (latitude: number) =>
  Math.sign(latitude - origin.latitude) * distanceBetween(origin, { ...origin, latitude });

const at = (seconds: number, meters: number, changes: Partial<LocationSample> = {}) => ({
  ...sampleAt(meters, START_TIME + seconds * 1000),
  ...changes,
});
const everySecond = (count: number, sample: (t: number) => LocationSample) =>
  Array.from({ length: count }, (_, t) => sample(t));

function play(track: TrackProcessor, samples: LocationSample[]) {
  const results = samples.map((s) => track.process(s));
  const route = results.map((r) => r.recordedCoordinate).filter((c): c is Coordinate => c !== null);
  return { ...(results.at(-1) as TrackResult), results, route };
}
const walk = (samples: LocationSample[], terrainHeightAt?: TerrainLookup) =>
  play(new TrackProcessor({ terrainHeightAt }), samples);

const expectWithin = (actual: number, expected: number, tolerance: number) =>
  expect(Math.abs(actual - expected)).toBeLessThanOrEqual(tolerance);

test('measures a straight walk', () => {
  expectWithin(walk(everySecond(1000, (t) => at(t, t * 1.2))).distance, 1200, 12);
});

test('totals never go down, and points keep the phone altitude next to the corrected one', () => {
  const wobbly = everySecond(300, (t) => at(t, t * 1.2 + 2 * Math.sin(t)));
  const { results, route } = walk(wobbly, () => 250);
  results.slice(1).forEach((r, i) => {
    expect(r.distance).toBeGreaterThanOrEqual(results[i]!.distance);
    expect(r.elevationGain).toBeGreaterThanOrEqual(results[i]!.elevationGain);
  });
  expect(route.length).toBeGreaterThan(50);
  expect(route.every((c) => c.altitude === 250 && c.rawAltitude === 300)).toBe(true);
});

test('altitude wobble on flat ground is not climb', () => {
  const wobble = everySecond(1800, (t) => at(t, t, { altitude: 300 + 2 * Math.sin(t / 9) }));
  expect(walk(wobble).elevationGain).toBe(0);
});

test('counts real climbs from phone altitude, ignoring its constant offset', () => {
  // Up and down 100 m, twice.
  const hill = (t: number) => 300 + 50 * (1 - Math.cos((2 * Math.PI * t) / 1200));
  const gain = (offset: number) =>
    walk(everySecond(2400, (t) => at(t, t, { altitude: hill(t) + offset }))).elevationGain;
  expectWithin(gain(0), 200, 6);
  expect(gain(-36)).toBeCloseTo(gain(0), 6);
});

test.each([300, null])('uses terrain when the phone altitude is %s', (altitude) => {
  const slope: TerrainLookup = (latitude) => 200 + metersNorth(latitude) * 0.1;
  const { elevationGain } = walk(everySecond(1000, (t) => at(t, t, { altitude })), slope);
  expectWithin(elevationGain, 100, 4);
});

// Surveyed ground is only known in alternating 200 m stretches. The phone reads 36 m off.
test.each([
  { outside: 214, inside: 214, startsInside: true },
  { outside: 214, inside: 214, startsInside: false },
  { outside: 214, inside: null, startsInside: true },
  { outside: 214, inside: null, startsInside: false },
  { outside: 286, inside: null, startsInside: true },
])('crossing the edge of the terrain is not climb: %j', ({ outside, inside, startsInside }) => {
  const isInside = (meters: number) => (Math.floor(meters / 200) % 2 === 0) === startsInside;
  const samples = everySecond(1000, (t) => at(t, t, { altitude: isInside(t) ? inside : outside }));
  const terrain: TerrainLookup = (latitude) => (isInside(metersNorth(latitude)) ? 250 : null);
  expect(walk(samples, terrain).elevationGain).toBe(0);
});

test('without terrain, phone altitude is converted to height above sea level', () => {
  const { route } = walk(everySecond(60, (t) => at(t, t, { altitude: 214 })));
  expect(route.at(-1)).toMatchObject({ altitude: 250, rawAltitude: 214 });
});

test('ignores altitude the phone marks as invalid', () => {
  const { route } = walk([
    at(0, 0, { altitude: 264 }),
    at(60, 50, { altitude: 0, verticalAccuracy: -1 }),
    at(120, 100, { altitude: 900, verticalAccuracy: 80 }),
  ]);
  expect(route.map((c) => c.altitude)).toEqual([300, 300, 300]);
});

test('rejects jumps, poor fixes and out-of-order samples, then recovers', () => {
  const track = new TrackProcessor();
  const before = play(track, everySecond(101, (t) => at(t, t)));
  for (const bad of [at(101, 700), at(102, 160, { accuracy: 60 }), at(50, 50)]) {
    expect(track.process(bad)).toEqual({
      displayCoordinate: before.displayCoordinate,
      recordedCoordinate: null,
      distance: before.distance,
      elevationGain: before.elevationGain,
    });
  }
  expectWithin(play(track, everySecond(100, (t) => at(103 + t, 103 + t))).distance, 200, 10);
});

test('still records when accuracy never gets good, as under dense trees', () => {
  const samples = everySecond(600, (t) => at(t, t, { accuracy: 18 }));
  expectWithin(walk(samples).distance, 570, 25);
});

test('resuming after a pause carries the totals on', () => {
  const track = new TrackProcessor();
  const before = play(track, everySecond(200, (t) => at(t, t)));
  track.resume(before.route.at(-1));
  const after = play(track, everySecond(200, (t) => at(900 + t, 200 + t)));
  expectWithin(after.distance, before.distance + 200, 15);
});

describe('after the app restarts', () => {
  const hill = (t: number) => at(t, t, { altitude: 214 + t * 0.1 });
  const restart = (samples: LocationSample[], terrainHeightAt?: TerrainLookup) => {
    const { distance, elevationGain, route } = walk(samples, terrainHeightAt);
    const lastPoint = route.at(-1) ?? null;
    return new TrackProcessor({
      terrainHeightAt,
      continueFrom: { distance, elevationGain, lastPoint },
    });
  };

  test.each([
    ['phone altitude', undefined],
    ['terrain', (latitude: number) => 250 + metersNorth(latitude) * 0.1],
  ])('carries on with the same totals using %s', (_name, terrain) => {
    const whole = walk(everySecond(1000, hill), terrain);
    const track = restart(everySecond(500, hill), terrain);
    const rest = play(track, everySecond(500, (t) => hill(500 + t)));
    expectWithin(rest.distance, whole.distance, 10);
    expectWithin(rest.elevationGain, whole.elevationGain, 3);
  });

  test('leaving the terrain afterwards is not a climb', () => {
    // Surveyed ground at 250 m ends just after the restart, and the phone reads 36 m high.
    const edge: TerrainLookup = (latitude) => (metersNorth(latitude) < 202 ? 250 : null);
    const flat = (t: number) => at(t, t, { altitude: 286 });
    const track = restart(everySecond(200, flat), edge);
    const { elevationGain, route } = play(track, everySecond(300, (t) => flat(205 + t)));
    expect(elevationGain).toBe(0);
    expect(route.at(-1)?.altitude).toBeCloseTo(250, 6);
  });

  test('a point without a raw altitude does not cause a climb', () => {
    // Recorded by a version that stored the phone altitude, 36 m below the terrain.
    const lastPoint: Coordinate = { ...at(0, 0), altitude: 214, rawAltitude: null, heading: null };
    const track = new TrackProcessor({
      terrainHeightAt: () => 250,
      continueFrom: { distance: 500, elevationGain: 40, lastPoint },
    });
    const { elevationGain } = play(track, everySecond(100, (t) => at(5 + t, 5 + t)));
    expect(elevationGain).toBe(40);
  });
});

test('the bundled terrain covers every trail with plausible heights', () => {
  const heightAt = createTerrainLookup(parkTerrain);
  const heights: (number | null)[] = [];
  const visit = (value: unknown) => {
    if (!Array.isArray(value)) return;
    if (typeof value[0] === 'number') heights.push(heightAt(value[1], value[0]));
    else value.forEach(visit);
  };
  allTrails.features.forEach((f) => visit(f.geometry.coordinates));
  expect(heights.length).toBeGreaterThan(1000);
  expect(heights.every((h) => h !== null && h > 170 && h < 480)).toBe(true);
  expect(heightAt(45, -80.36)).toBeNull();
  expect(heightAt(NaN, NaN)).toBeNull();
});
