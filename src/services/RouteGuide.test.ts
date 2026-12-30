import { getInstruction } from '../utils/instruction';
import { getPlace, getSuggestedRoute, type SuggestedRoute } from '../utils/trailNetwork';
import { getTrailCoordinates } from '../utils/trails';
import { buildWalk, getPointAt, reverseSteps } from '../utils/walk';
import { formatWalkingTime } from '../utils/walkText';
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
    instruction: () => getInstruction(line()),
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
    ]);

    const atAlpine = createGuide({ start: getPointAt(buildWalk(route('shortcut-loop').steps), 0) });
    atAlpine.guide.handlePosition(onTrail('ridge-run', 1));
    const names = atAlpine.guide
      .getDestinations(atAlpine.guide.getSpot()!)
      .map(({ name }) => name);
    expect(names).toEqual(['your start', 'Craigleith', 'Georgian Peaks', 'Dorothy Drive']);
  });

  test('lists the other places by how long they take', () => {
    const { guide, line } = createGuide();
    guide.handlePosition(onTrail('ridge-run', 1));
    guide.goBack();
    const { options } = line() as Extract<Line, { kind: 'back' }>;
    expect(options.map(({ destination }) => destination.id)).toHaveLength(4);
    expect(options[0]!.destination.id).toBe('alpine');
    expect(options[0]!.seconds).toBeCloseTo(line().walk.seconds);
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
    const { guide, line, walk, instruction } = createGuide();
    const way = buildWalk(route('river-route-and-back').steps);
    walk(0, 700, way);
    guide.goBack();
    expect(line().startsBack).toBe(true);
    expect(instruction()).toMatchObject({ icon: 'back', words: 'Turn round, back along' });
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
      icon: 'straight',
      words: 'Set off on',
      name: 'River path',
      distance: null,
    });
    walk(5, 200);
    expect(instruction()).toMatchObject({ words: 'Right onto', name: 'Shortcut' });
    const { length } = line().walk;
    walk(200, length - 100);
    expect(instruction()).toMatchObject({ words: 'Keep going to', name: 'Alpine', distance: '100m' });
    walk(length - 100, length - 10);
    expect(instruction()).toMatchObject({ words: 'You’re back at', name: 'Alpine' });
    expect(getMetersLeft(line())).toBeLessThan(25);
  });

  test('says how far away the route is when they leave it', () => {
    const { guide, walk, instruction } = createGuide();
    guide.followRoute({ route: route('across-craigleith-and-back'), isReversed: false });
    walk(0, 400);
    guide.handlePosition(AWAY);
    expect(instruction()).toMatchObject({ icon: 'off-line', words: 'The route is' });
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
