import { getInstruction } from '../utils/instruction';
import {
  findSpot,
  getPlace,
  getSuggestedRoute,
  routes,
  type SuggestedRoute,
} from '../utils/trailNetwork';
import { getTurns } from '../utils/turns';
import { getTrailCoordinates } from '../utils/trails';
import { buildWalk, getBearingAt, getPointAt, reverseSteps } from '../utils/walk';
import { formatWalkingTime } from '../utils/walkText';
import { bearingBetween } from '../utils/geo';
import type { Coordinate, LatLng } from '../types';
import {
  getChosenWalk,
  getMetersLeft,
  getRouteStart,
  RouteGuide,
  type Line,
} from './RouteGuide';

const route = (id: string): SuggestedRoute => getSuggestedRoute(id)!;
const onTrail = (id: string, fraction: number): LatLng => {
  const points = getTrailCoordinates(id);
  return points[Math.floor((points.length - 1) * fraction)]!;
};
const AWAY = { latitude: 44.6, longitude: -80.3 };

/** Somewhere in the area of the trails that is about that far from the nearest one. */
function findOffTrails(meters: number): LatLng {
  for (let i = 0; i < 1600; i++) {
    const position = {
      latitude: 44.5 + (i % 40) * 0.001,
      longitude: -80.39 + Math.floor(i / 40) * 0.0015,
    };
    if (Math.abs(findSpot(position)!.offset - meters) < 20) return position;
  }
  throw new Error('No such place');
}

function createGuide({ start = null as LatLng | null, saved = null as string | null } = {}) {
  const storage = { value: saved };
  const track = jest.fn();
  const offRoute = { notify: jest.fn(), clear: jest.fn() };
  const guide = new RouteGuide({
    isRecording: () => start !== null,
    getRecordingStart: () => start,
    track,
    offRoute,
    storage: {
      get: () => storage.value,
      set: (value) => {
        storage.value = value;
      },
    },
  });
  const line = () => guide.getState().line!;
  return {
    guide,
    storage,
    track,
    offRoute,
    line,
    instruction: () => getInstruction(line(), guide.getState()),
    /** Points the phone that way. */
    face: (bearing: number, isRough = false) =>
      guide.setHeading({ bearing: (bearing + 360) % 360, isRough }),
    /** Walks along the line that they are following, or along another walk. */
    walk(from: number, to: number, along = line().walk) {
      const step = Math.sign(to - from) * 10;
      for (let at = from; Math.abs(to - at) > 10; at += step) {
        guide.handlePosition(getPointAt(along, at));
      }
      guide.handlePosition(getPointAt(along, to));
    },
  };
}

describe('way back', () => {
  test('goes to the nearest clubhouse when nothing is being recorded', () => {
    const { guide, line, instruction } = createGuide();
    guide.handlePosition(onTrail('ridge-run', 1));
    expect(guide.goBack()).toBe('shown');
    expect(line().destination).toBe('Alpine');
    expect(formatWalkingTime(line().walk.seconds)).toMatch(/min$/);
    expect(instruction().words).toMatch(/Set off on|Turn round|onto|on$/);
  });

  test('goes to where the recording started, unless that is one of the places', () => {
    const { guide, line } = createGuide({ start: onTrail('northside-trail', 0.5) });
    guide.handlePosition(onTrail('ridge-run', 1));
    guide.goBack();
    expect(line().destination).toBe('your start');
    expect(guide.getDestinations(guide.getSpot()!).map(({ name }) => name)).toEqual([
      'your start',
      'Alpine',
      'Craigleith',
      'Georgian Peaks',
      'Dorothy Drive',
      'Sideroad 21',
    ]);

    const atAlpine = createGuide({ start: getPointAt(buildWalk(route('shortcut-loop').steps), 0) });
    atAlpine.guide.handlePosition(onTrail('ridge-run', 1));
    const names = atAlpine.guide
      .getDestinations(atAlpine.guide.getSpot()!)
      .map(({ name }) => name);
    expect(names).toEqual([
      'your start',
      'Craigleith',
      'Georgian Peaks',
      'Dorothy Drive',
      'Sideroad 21',
    ]);
  });

  test('lists the other places by how long they take', () => {
    const { guide, line } = createGuide();
    guide.handlePosition(onTrail('ridge-run', 1));
    guide.goBack();
    const { options } = line() as Extract<Line, { kind: 'back' }>;
    expect(options.map(({ destination }) => destination.id)).toHaveLength(5);
    // The road is closer from up here, but it goes to a clubhouse unless they pick another place.
    expect(options[0]!.destination.id).toBe('sideroad-21');
    expect(line().destination).toBe('Alpine');
    const alpine = options.find(({ destination }) => destination.id === 'alpine')!;
    expect(alpine.seconds).toBeCloseTo(line().walk.seconds);
    options.slice(1).forEach(({ seconds }, i) => {
      expect(seconds).toBeGreaterThanOrEqual(options[i]!.seconds);
    });
  });

  test('says no when they are not on the trails, or are already there', () => {
    const { guide } = createGuide();
    expect(guide.goBack()).toBe('off-trails');
    guide.handlePosition(AWAY);
    expect(guide.goBack()).toBe('off-trails');
    guide.handlePosition(getPointAt(buildWalk(route('shortcut-loop').steps), 20));
    expect(guide.goBack()).toBe('there');
    expect(guide.getState().line).toBeNull();
  });

  test('points to the nearest trail first when they are off the trails', () => {
    const { guide, line, instruction, track, face } = createGuide();
    const off = findOffTrails(300);
    guide.handlePosition(off);
    const { offset } = findSpot(off)!;
    expect(guide.goBack()).toBe('shown');
    expect(track).toHaveBeenCalledWith(
      'way_back_shown',
      expect.objectContaining({ is_off_trails: true })
    );
    expect(line().isAway).toBe(true);
    const trail = getPointAt(line().walk, 0);
    face(bearingBetween(off, trail) + 180);
    expect(instruction()).toMatchObject({
      words: 'The trail is behind you',
      name: `${Math.round(offset / 10) * 10}m away`,
    });

    // Straight there.
    for (let i = 1; i <= 30; i++) {
      guide.handlePosition({
        latitude: off.latitude + ((trail.latitude - off.latitude) * i) / 30,
        longitude: off.longitude + ((trail.longitude - off.longitude) * i) / 30,
      });
    }
    expect(line()).toMatchObject({ isAway: false, progress: { isOffLine: false } });
    expect(instruction().words).not.toMatch(/ is /);
  });

  test('has not arrived while they are off the trails, even if it is close to there', () => {
    const { guide, line, instruction } = createGuide();
    const start = getPointAt(buildWalk(route('shortcut-loop').steps), 0);
    // North-west of Alpine, where the nearest trail is the one that ends there.
    const away = [...Array(36).keys()]
      .map((i) => ({
        latitude: start.latitude + (200 * Math.cos(i / 5.73)) / 111195,
        longitude: start.longitude + (200 * Math.sin(i / 5.73)) / 79300,
      }))
      .find((position) => {
        const { offset } = findSpot(position)!;
        return offset > 150;
      })!;
    guide.handlePosition(away);
    expect(guide.goBack()).toBe('shown');
    guide.handlePosition({ ...away, latitude: away.latitude + 0.00001 });
    expect(line().isAway).toBe(true);
    expect(instruction().words).toMatch(/^The trail is/);
  });

  test('starts again from where they are when they go another way', () => {
    const { guide, line, walk } = createGuide();
    guide.handlePosition(onTrail('ridge-run', 1));
    guide.goBack();
    const first = line().walk;
    walk(0, 300);
    expect(line().walk).toBe(first);
    guide.handlePosition(onTrail('northside-trail', 0.6));
    expect(line().walk).not.toBe(first);
    expect(line()).toMatchObject({ kind: 'back', destination: 'Alpine' });
    expect(line().progress.isOffLine).toBe(false);
  });

  test('tells someone who is walking away from it to turn round', () => {
    const { guide, line, walk, instruction, face } = createGuide();
    const way = buildWalk(route('river-route-and-back').steps);
    walk(0, 700, way);
    guide.goBack();
    expect(instruction()).toMatchObject({ icon: 'back', words: 'Turn round and follow' });
    // The compass knows that they have turned round before they have walked anywhere.
    face(getBearingAt(line().walk, 0));
    expect(instruction().words).not.toMatch(/Turn round/);
  });

  test('keeps telling them to turn round while they walk on away from it', () => {
    const { guide, line, instruction, face } = createGuide();
    const way = buildWalk(route('river-route-and-back').steps);
    guide.handlePosition(getPointAt(way, 700));
    guide.goBack();
    for (let at = 710; at < 1100; at += 10) {
      guide.handlePosition(getPointAt(way, at));
      face(getBearingAt(way, at));
      expect(instruction().words).toBe('Turn round and follow');
    }
    expect(line().walk.length).toBeGreaterThan(1050);
  });

  test('gives their route back if they only looked', () => {
    const { guide, line, walk } = createGuide();
    guide.followRoute({ route: route('enchanted-forest-loop'), isReversed: false });
    walk(0, 1000);
    guide.goBack();
    expect(line().kind).toBe('back');
    guide.goBack({ to: guide.getDestinations(guide.getSpot()!)[1] });
    guide.stopFollowing();
    expect(line().kind).toBe('route');
    expect(line().progress.distance).toBeCloseTo(1000, -2);

    guide.goBack();
    walk(0, 200);
    // Drawing it again from here doesn't bring back the route that they gave up.
    guide.goBack();
    guide.stopFollowing();
    expect(guide.getState().line).toBeNull();
  });
});

describe('following a route', () => {
  test('gives directions all the way round', () => {
    const { guide, line, walk, instruction } = createGuide();
    guide.followRoute({ route: route('shortcut-loop'), isReversed: false });
    walk(0, 5);
    expect(instruction()).toEqual({
      icon: 'set-off',
      pointer: null,
      words: 'Set off on',
      name: 'River path',
      distance: null,
    });
    walk(5, 200);
    expect(instruction()).toMatchObject({ words: 'Sharp right onto', name: 'Shortcut' });
    const { length } = line().walk;
    walk(200, length - 100);
    expect(instruction()).toMatchObject({ words: 'Keep going to', name: 'Alpine', distance: '100m' });
    walk(length - 100, length - 10);
    expect(instruction()).toMatchObject({ words: 'You’re back at', name: 'Alpine' });
    expect(getMetersLeft(line())).toBeLessThan(25);
  });

  describe('to someone who is not at its start yet', () => {
    const choice = { route: route('northside-and-back'), isReversed: false };
    const start = getPointAt(getChosenWalk(choice), 0);
    /** Up the road from the start, near enough to it to set off on the route. */
    const upTheRoad = { ...start, latitude: start.latitude - 80 / 111195 };
    const toStart = bearingBetween(upTheRoad, start);

    function startUpTheRoad() {
      const setup = createGuide({ start: upTheRoad });
      setup.guide.handlePosition(upTheRoad);
      setup.guide.startRoute(choice);
      return setup;
    }

    test.each([
      ['ahead', 0, 0],
      ['on your left', 90, -90],
      ['on your right', -90, 90],
      ['behind you', 170, -170],
    ])('points to it when it is %s', (side, turned, pointer) => {
      const { instruction, face } = startUpTheRoad();
      face(toStart + turned);
      expect(instruction()).toMatchObject({ words: `The start is ${side}`, name: '80m away' });
      expect(instruction().pointer).toBeCloseTo(pointer);
    });

    test('does not point anywhere without knowing which way they face', () => {
      const { instruction } = startUpTheRoad();
      expect(instruction()).toMatchObject({ icon: 'away', pointer: null, words: 'The start is' });
    });

    test('tells them which way to set off once they are there', () => {
      const { guide, line, instruction, face } = startUpTheRoad();
      guide.handlePosition(start);
      const along = getBearingAt(line().walk, 0);
      face(along);
      expect(instruction()).toMatchObject({ words: 'Set off on', name: 'South path', pointer: 0 });
      face(along + 180);
      expect(instruction()).toMatchObject({ icon: 'back', words: 'Turn round and follow' });
    });
  });

  describe('at a junction', () => {
    /** On the Shortcut Loop. Another trail is close beside its first turn, but not the second. */
    function goToTurn(metersPast: number, number = 1) {
      const setup = createGuide();
      setup.guide.followRoute({ route: route('shortcut-loop'), isReversed: false });
      const turn = setup.line().turns[number]!;
      setup.face(0);
      setup.walk(0, turn.distance + metersPast);
      return { ...setup, turn };
    }

    test('points along the trail to take, whichever way they face', () => {
      const { instruction, turn, face } = goToTurn(-10);
      expect(turn).toMatchObject({ words: 'Slight right onto', name: 'Northside Trail' });
      face(turn.bearing!);
      expect(instruction()).toMatchObject({
        words: 'Take',
        name: 'Northside Trail',
        distance: '10m',
      });
      expect(instruction().pointer).toBeCloseTo(0);
      face(turn.bearing! + 90);
      expect(instruction().pointer).toBeCloseTo(-90);
    });

    test('still does when GPS has them just past it', () => {
      const { instruction } = goToTurn(6);
      expect(instruction()).toMatchObject({
        words: 'Take',
        name: 'Northside Trail',
        distance: null,
      });
    });

    test('says left or right from further away, or without a compass', () => {
      const { guide, line, walk, instruction, face } = createGuide();
      guide.followRoute({ route: route('shortcut-loop'), isReversed: false });
      const { distance } = line().turns[1]!;
      walk(0, distance - 60);
      face(getBearingAt(line().walk, distance - 60));
      expect(instruction()).toMatchObject({ words: 'Slight right onto', pointer: null });
      walk(distance - 60, distance - 10);
      guide.setHeading(null);
      expect(instruction()).toMatchObject({ words: 'Slight right onto', pointer: null });
    });

    test('does not point where a compass could mean another trail', () => {
      const { instruction, turn, line, face } = goToTurn(-10, 0);
      face(getBearingAt(line().walk, turn.distance - 20));
      expect(instruction()).toMatchObject({ words: 'Sharp right onto', pointer: null });
      const turns = routes.flatMap(({ steps }) => getTurns(buildWalk(steps)));
      const pointed = turns.filter(({ bearing }) => bearing !== null);
      expect(pointed.length).toBeGreaterThan(turns.length / 3);
      expect(pointed.length).toBeLessThan(turns.length);
      expect(turns.filter(({ icon }) => icon === 'back').every((t) => t.bearing === null)).toBe(true);
    });
  });

  test('has not begun while they only pass near a later part of it', () => {
    const { guide, line, instruction } = createGuide();
    const follow = (id: string) => {
      guide.followRoute({ route: route(id), isReversed: false });
      return line().walk;
    };
    // Up the road from Alpine, where a switchback of Northside Trail comes within 40m.
    const start = getPointAt(follow('northside-and-back'), 0);
    for (let d = 30; d < 100; d += 5) {
      guide.handlePosition({
        latitude: start.latitude - (d * 0.5) / 111195,
        longitude: start.longitude - (d * 0.866) / 79300,
      });
      expect(line().progress.distance).toBeLessThan(20);
    }
    expect(instruction().words).toMatch(/^The start is /);

    // On the last stretch of a loop.
    const loop = follow('shortcut-loop');
    for (let d = 30; d < 100; d += 5) guide.handlePosition(getPointAt(loop, loop.length - d));
    expect(line()).toMatchObject({ progress: { distance: 0 }, hasFinished: false });
    expect(instruction().words).toMatch(/^The start is /);
  });

  test('tells them to turn round when they walk it the wrong way', () => {
    const { guide, walk, instruction } = createGuide();
    guide.followRoute({ route: route('enchanted-forest-loop'), isReversed: false });
    walk(0, 1500);
    expect(instruction().words).not.toMatch(/Turn round/);
    walk(1500, 1430);
    expect(instruction()).toMatchObject({ icon: 'back', words: 'Turn round and follow' });
    walk(1430, 1480);
    expect(instruction().words).not.toMatch(/Turn round/);
  });

  describe('with a compass', () => {
    /** Halfway along River path, which runs straight for a while. */
    function standOnTheWay() {
      const setup = createGuide();
      const choice = { route: route('river-route-and-back'), isReversed: false };
      const walk = getChosenWalk(choice);
      setup.guide.handlePosition(getPointAt(walk, 150));
      setup.guide.startRoute(choice);
      return { ...setup, along: getBearingAt(walk, 150), at: getPointAt(walk, 150) };
    }

    test('tells them to turn round before they have walked anywhere', () => {
      const { guide, instruction, face, along } = standOnTheWay();
      face(along);
      expect(instruction()).toMatchObject({ words: 'Straight on to', name: 'River Route' });
      face(along + 180);
      expect(instruction()).toMatchObject({ words: 'Turn round and follow', name: 'River path' });
      // Ahead or behind takes no better compass than this.
      face(along + 180, true);
      expect(instruction().words).toBe('Turn round and follow');
      guide.setHeading(null);
      expect(instruction().words).toBe('Straight on to');
    });

    test('points along the trail when that is to their side', () => {
      const { instruction, face, along } = standOnTheWay();
      face(along + 90);
      expect(instruction()).toMatchObject({ words: 'Follow', name: 'River path' });
      expect(instruction().pointer).toBeCloseTo(-90, -1);
      face(along + 90, true);
      expect(instruction()).toMatchObject({ words: 'Straight on to', pointer: null });
    });

    test('points to the route when they stand beside it, but not when they walk along it', () => {
      const { guide, instruction, face, along, at } = standOnTheWay();
      const move = (from: LatLng, bearing: number, meters: number) => ({
        latitude: from.latitude + (meters * Math.cos((bearing * Math.PI) / 180)) / 111195,
        longitude: from.longitude + (meters * Math.sin((bearing * Math.PI) / 180)) / 79300,
      });
      for (const meters of [15, 38]) guide.handlePosition(move(at, along + 90, meters));
      face(along + 90);
      expect(instruction()).toMatchObject({ words: 'The route is behind you', name: '40m away' });
      face(along - 90);
      expect(instruction()).toMatchObject({ words: 'The route is ahead' });

      // Poor GPS may be all there is to it.
      guide.handlePosition({ ...move(at, along + 90, 38), accuracy: 25 });
      expect(instruction().words).not.toMatch(/^The route/);

      const beside = move(at, along + 90, 38);
      for (const meters of [15, 30]) guide.handlePosition(move(beside, along, meters));
      face(along);
      expect(instruction()).toMatchObject({ words: 'Straight on to', name: 'River Route' });
    });
  });

  describe('is walked in order', () => {
    test.each(routes.map(({ id }) => [id] as const))(
      'so %s does not end for someone who sets off the wrong way',
      (id) => {
        for (const isReversed of [false, true]) {
          const { guide, line, walk, instruction, face } = createGuide();
          const choice = { route: route(id), isReversed };
          const whole = getChosenWalk(choice);
          guide.handlePosition(getPointAt(whole, 170));
          guide.startRoute(choice);
          expect(line().progress.distance).toBeLessThan(180);
          walk(170, 0, whole);
          expect(line().progress.distance).toBeLessThan(30);
          // And on, along the way home.
          walk(whole.length, whole.length - 300, whole);
          expect(line().progress.distance).toBeLessThan(whole.length / 2);
          expect(line()).toMatchObject({ hasFinished: false });
          // They go back to where they were, and set off again.
          walk(whole.length - 300, whole.length, whole);
          walk(0, 400, whole);
          expect(Math.abs(line().progress.distance - 400)).toBeLessThan(40);
          face(getBearingAt(whole, line().progress.distance));
          expect(instruction().words).not.toBe('Turn round and follow');
        }
      }
    );

    test('so they are told to turn round, and not that they are nearly there', () => {
      const { guide, line, walk, instruction, face } = createGuide();
      const choice = { route: route('river-route-and-back'), isReversed: false };
      const whole = getChosenWalk(choice);
      guide.handlePosition(getPointAt(whole, 170));
      guide.startRoute(choice);
      for (let at = 170; at > 40; at -= 10) {
        walk(at, at - 10, whole);
        face(getBearingAt(whole, at - 10) + 180);
        expect(instruction()).toMatchObject({ words: 'Turn round and follow', name: 'River path' });
        expect(line().progress.distance).toBeLessThan(170);
      }
    });

    test('but they can turn back early, and change their mind', () => {
      const { guide, line, walk } = createGuide();
      guide.followRoute({ route: route('river-route-and-back'), isReversed: false });
      const { length } = line().walk;
      walk(0, 900);
      walk(900, 840);
      expect(line().progress.distance).toBeLessThan(900);
      walk(840, 700);
      expect(Math.abs(line().progress.distance - (length - 700))).toBeLessThan(25);
      walk(700, 800);
      expect(Math.abs(line().progress.distance - 800)).toBeLessThan(25);
    });

    test('and they stay on the way home if they walk back a bit', () => {
      const { guide, line, walk } = createGuide();
      guide.followRoute({ route: route('river-route-and-back'), isReversed: false });
      const { length } = line().walk;
      walk(0, length - 700);
      walk(length - 700, length - 850);
      expect(Math.abs(line().progress.distance - (length - 850))).toBeLessThan(25);
    });

    test('also after the app was closed', () => {
      const start = onTrail('river-route', 0);
      const before = createGuide({ start });
      before.guide.followRoute({ route: route('river-route-and-back'), isReversed: false });
      before.walk(0, 900);
      const { guide, line, walk } = createGuide({ start, saved: before.storage.value });
      guide.resumeRoute();
      walk(900, 700);
      expect(line().progress.distance).toBeGreaterThan(line().walk.length / 2);
    });
  });

  test('never sends anyone the wrong way, wherever they are and whichever way they face', () => {
    const size = (angle: number) => Math.abs(((((angle + 180) % 360) + 360) % 360) - 180);
    for (const { id } of routes) {
      const { guide, line, instruction, face } = createGuide();
      guide.followRoute({ route: route(id), isReversed: false });
      const { walk } = line();
      for (let at = 0; at < walk.length - 30; at += 30) {
        for (const step of [20, 10, 0]) guide.handlePosition(getPointAt(walk, Math.max(0, at - step)));
        const { distance } = line().progress;
        // Where it winds, there is more than one way that it goes about here.
        const ways = [-20, -10, 0, 10, 20].map((meters) => getBearingAt(walk, distance + meters));
        for (let bearing = 0; bearing < 360; bearing += 45) {
          face(bearing);
          const { icon, pointer, words } = instruction();
          const off = ways.map((way) => size(way - bearing));
          if (icon === 'back' && words === 'Turn round and follow') {
            expect(Math.min(...off)).toBeGreaterThan(120);
          } else if (words === 'Follow') {
            expect(Math.min(...ways.map((way) => size(way - bearing - pointer!)))).toBeLessThan(1);
          } else if (pointer === null) {
            // "Left" and "straight on" are for someone who faces along it.
            expect(Math.min(...off)).toBeLessThanOrEqual(60);
          }
        }
      }
    }
  });

  test('says how far away the route is when they leave it', () => {
    const { guide, walk, instruction } = createGuide();
    guide.followRoute({ route: route('across-craigleith-and-back'), isReversed: false });
    walk(0, 400);
    guide.handlePosition(AWAY);
    expect(instruction()).toMatchObject({ icon: 'away' });
    expect(instruction().words).toMatch(/^The route is /);
    expect(instruction().name).toMatch(/km away$/);
  });

  test('starts from where they are, if they are on it', () => {
    const { guide, line, walk } = createGuide();
    const choice = { route: route('enchanted-forest-loop'), isReversed: false };
    walk(1200, 1400, buildWalk(choice.route.steps));
    expect(getRouteStart(choice, guide.getState().position)).toMatchObject({ from: 'here' });
    guide.startRoute(choice);
    expect(line().progress.distance).toBeCloseTo(1400, -2);
    expect(line()).toMatchObject({ kind: 'route', approach: null });
  });

  test('shows the way to its start first from anywhere else on the trails', () => {
    const { guide, line, walk, instruction, track } = createGuide();
    guide.handlePosition(onTrail('ridge-run', 1));
    guide.startRoute({ route: route('enchanted-forest-loop'), isReversed: false });
    expect(track).toHaveBeenCalledWith('route_started', expect.objectContaining({ from: 'elsewhere' }));
    const { approach } = line() as Extract<Line, { kind: 'route' }>;
    expect(approach).toMatchObject({ to: 'start' });

    // Part of the way there is on the route as well, which must not count as having started it.
    walk(0, approach!.walk.length - 100, approach!.walk);
    expect(line().progress.distance).toBe(0);
    expect(instruction()).toMatchObject({ words: 'Keep going to', name: 'the start' });
    guide.handlePosition(getPointAt(approach!.walk, approach!.walk.length));
    expect(line()).toMatchObject({ approach: null, progress: { distance: 0 } });
    expect(instruction()).toMatchObject({ words: 'Set off on' });
  });

  test('cannot tell them the way when they are not on the trails', () => {
    const choice = { route: route('shortcut-loop'), isReversed: false };
    expect(getRouteStart(choice, null)).toBeNull();
    expect(getRouteStart(choice, AWAY)).toBeNull();
  });

  test('shows the way back onto it when they leave it', () => {
    const { guide, line, walk, instruction } = createGuide();
    guide.followRoute({ route: route('river-route-and-back'), isReversed: false });
    walk(0, 1000);
    const left = line().progress.distance;
    // Up Ridge Run, which leaves the River Route.
    const wrong = onTrail('ridge-run', 0.3);
    guide.handlePosition(wrong);
    const { approach } = line() as Extract<Line, { kind: 'route' }>;
    expect(approach).toMatchObject({ to: 'route' });
    expect(instruction().icon).not.toBe('off-line');

    walk(0, approach!.walk.length, approach!.walk);
    expect(line()).toMatchObject({ approach: null });
    expect(Math.abs(line().progress.distance - left)).toBeLessThan(500);
  });

  describe('the notification for leaving it', () => {
    const START = Date.UTC(2026, 0, 10, 15);
    /** Follows the River Route while recording, with a fix every 10 seconds. */
    function startRecording({ saved = null as string | null } = {}) {
      const setup = createGuide({ start: onTrail('river-route', 0), saved });
      const { guide } = setup;
      let seconds = 0;
      const hear = (position: LatLng) => {
        seconds += 10;
        guide.handlePosition(position, {
          ...position,
          timestamp: START + seconds * 1000,
          accuracy: 5,
        } as Coordinate);
      };
      if (saved) guide.resumeRoute();
      else guide.followRoute({ route: route('river-route-and-back'), isReversed: false });
      const follow = (from: number, to: number) => {
        for (let at = from; at <= to; at += 10) hear(getPointAt(setup.line().walk, at));
      };
      /** North, into the hill. */
      const wander = (fixes: number) => {
        for (let i = 0; i < fixes; i++) hear({ ...AWAY, latitude: AWAY.latitude + i * 0.0001 });
      };
      return { ...setup, hear, follow, wander };
    }

    test('comes once, and is taken back when they are on it again', () => {
      const { offRoute, track, follow, wander } = startRecording();
      follow(0, 1000);
      offRoute.clear.mockClear();
      wander(60);
      expect(offRoute.notify).toHaveBeenCalledTimes(1);
      expect(track).toHaveBeenCalledWith('route_left', {
        route_id: 'river-route-and-back',
      });
      expect(offRoute.clear).not.toHaveBeenCalled();
      follow(1000, 1050);
      expect(offRoute.clear).toHaveBeenCalledTimes(1);
    });

    test('is taken back when they stop following it', () => {
      const { guide, offRoute, follow, wander } = startRecording();
      follow(0, 1000);
      wander(60);
      offRoute.clear.mockClear();
      guide.stopFollowing();
      expect(offRoute.clear).toHaveBeenCalledTimes(1);
    });

    test('does not come again after a look at the way back', () => {
      const { guide, offRoute, follow, wander, hear } = startRecording();
      follow(0, 1000);
      wander(60);
      hear(onTrail('ridge-run', 0.5));
      expect(guide.goBack()).toBe('shown');
      guide.stopFollowing();
      wander(60);
      expect(offRoute.notify).toHaveBeenCalledTimes(1);
    });

    test('does not come from positions on the map without a recording', () => {
      const { guide, offRoute, walk } = createGuide();
      guide.followRoute({
        route: route('river-route-and-back'),
        isReversed: false,
      });
      walk(0, 1000);
      for (let i = 0; i < 60; i++) guide.handlePosition({ ...AWAY, latitude: 44.6 + i * 0.0001 });
      expect(offRoute.notify).not.toHaveBeenCalled();
    });

    test('does not come on the way to its start', () => {
      const { guide, offRoute, hear } = startRecording();
      hear(onTrail('ridge-run', 1));
      guide.startRoute({
        route: route('enchanted-forest-loop'),
        isReversed: false,
      });
      [...getTrailCoordinates('ridge-run')].reverse().forEach(hear);
      expect(offRoute.notify).not.toHaveBeenCalled();
    });

    test('does not come after they finished it, wherever they walk then', () => {
      const { guide, offRoute, storage, line, follow, wander } = startRecording();
      follow(0, line().walk.length);
      follow(0, 600);
      wander(60);
      expect(offRoute.notify).not.toHaveBeenCalled();

      const after = startRecording({ saved: storage.value });
      after.follow(0, 600);
      after.wander(60);
      expect(after.offRoute.notify).not.toHaveBeenCalled();
      expect(guide.getState().line).toMatchObject({ hasFinished: true });
    });

    test('does not come again after a restart, and is still taken back', () => {
      const before = startRecording();
      before.follow(0, 1000);
      before.wander(60);
      expect(before.offRoute.notify).toHaveBeenCalledTimes(1);

      const { offRoute, follow, wander } = startRecording({ saved: before.storage.value });
      wander(60);
      expect(offRoute.notify).not.toHaveBeenCalled();
      expect(offRoute.clear).not.toHaveBeenCalled();
      follow(1000, 1050);
      expect(offRoute.clear).toHaveBeenCalledTimes(1);
    });

    test('is taken back when they start another route', () => {
      const { guide, offRoute, follow, wander } = startRecording();
      follow(0, 1000);
      wander(60);
      offRoute.clear.mockClear();
      guide.startRoute({ route: route('enchanted-forest-loop'), isReversed: false });
      expect(offRoute.clear).toHaveBeenCalled();
    });

    test('does not come when they leave it just before its end', () => {
      const { offRoute, line, follow, wander } = startRecording();
      follow(0, line().walk.length - 100);
      wander(60);
      expect(line().progress.isOffLine).toBe(true);
      expect(offRoute.notify).not.toHaveBeenCalled();
    });
  });

  test('starts with the recording if it is on the map and they are at its start', () => {
    const { guide, line } = createGuide();
    const choice = { route: route('shortcut-loop'), isReversed: false };
    guide.show(choice);
    guide.handlePosition(onTrail('ridge-run', 1));
    guide.startShown();
    expect(guide.getState()).toMatchObject({ line: null, shown: choice });
    guide.handlePosition(getPointAt(buildWalk(choice.route.steps), 0));
    guide.startShown();
    expect(line().kind).toBe('route');
    expect(guide.getState().shown).toBeNull();
  });

  test('does not finish while they wander about the start', () => {
    const { guide, line } = createGuide();
    guide.followRoute({ route: route('shortcut-loop'), isReversed: false });
    const { latitude, longitude } = getPointAt(line().walk, 0);
    for (let i = 0; i < 12; i++) {
      const [north, east] = [[0, 0], [25, 0], [25, 30], [0, 30]][i % 4]!;
      guide.handlePosition({
        latitude: latitude + north! / 111195,
        longitude: longitude + east! / 79300,
      });
    }
    expect(line().progress.distance).toBeLessThan(60);
  });

  test('goes on from where they are if they reach it partway instead of at its start', () => {
    const { guide, line, walk } = createGuide();
    const choice = { route: route('river-route-and-back'), isReversed: false };
    const ridgeRun = getTrailCoordinates('ridge-run');
    guide.handlePosition(ridgeRun[Math.floor(ridgeRun.length / 2)]!);
    guide.startRoute(choice);
    expect(line()).toMatchObject({ approach: { to: 'start' } });
    walk(900, 1300, getChosenWalk(choice));
    expect(line()).toMatchObject({ approach: null });
    expect(Math.abs(line().progress.distance - 1300)).toBeLessThan(30);
  });

  test('is still there after the app was closed during a recording', () => {
    const start = onTrail('northside-trail', 0);
    const before = createGuide({ start });
    before.guide.followRoute({ route: route('sweet-steeps-loop'), isReversed: true });
    before.walk(0, 1200);

    const after = createGuide({ start, saved: before.storage.value });
    after.guide.resumeRoute();
    const line = after.line() as Extract<Line, { kind: 'route' }>;
    expect(line.choice).toMatchObject({ isReversed: true, route: { id: 'sweet-steeps-loop' } });
    expect(line.walk.length).toBeCloseTo(
      buildWalk(reverseSteps(route('sweet-steeps-loop').steps)).length
    );
    expect(Math.abs(line.progress.distance - 1200)).toBeLessThan(60);

    after.guide.endHike();
    expect(after.storage.value).toBeNull();
  });

  test('still leads to its start after the app was closed on the way there', () => {
    const ridgeRun = getTrailCoordinates('ridge-run');
    const before = createGuide({ start: ridgeRun.at(-1)! });
    before.guide.handlePosition(ridgeRun.at(-1)!);
    before.guide.startRoute({ route: route('enchanted-forest-loop'), isReversed: false });
    expect(before.line()).toMatchObject({ approach: { to: 'start' } });

    const { guide, line, storage } = createGuide({ saved: before.storage.value, start: AWAY });
    guide.resumeRoute();
    guide.handlePosition(AWAY);
    expect(JSON.parse(storage.value!)).toMatchObject({ isComing: true });
    guide.handlePosition(ridgeRun.at(-5)!);
    expect(line()).toMatchObject({ approach: { to: 'start' }, progress: { distance: 0 } });
  });

  test('is not kept when nothing is being recorded', () => {
    const { guide, storage } = createGuide();
    guide.followRoute({ route: route('shortcut-loop'), isReversed: false });
    expect(storage.value).toBeNull();
  });
});

test('shows one route at a time', () => {
  const { guide } = createGuide();
  const choice = { route: route('shortcut-loop'), isReversed: false };
  guide.view(choice);
  expect(guide.getState().viewed).toBe(choice);
  guide.show(choice);
  expect(guide.getState()).toMatchObject({ viewed: null, shown: choice });
  guide.followRoute(choice);
  expect(guide.getState()).toMatchObject({ viewed: null, shown: null });
  expect(getPlace(choice.route.placeId).name).toBe(guide.getState().line!.destination);
});

test('shows the route that they asked for last, in place of the line that was there', () => {
  const { guide } = createGuide();
  guide.handlePosition(onTrail('ridge-run', 1));
  guide.goBack();
  const choice = { route: route('shortcut-loop'), isReversed: false };
  guide.show(choice);
  expect(guide.getState()).toMatchObject({ line: null, shown: choice });
});
