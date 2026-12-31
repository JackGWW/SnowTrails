import { distanceBetween } from './geo';
import { advance, START, type Progress } from './progress';
import {
  findSpot,
  getEnd,
  getExits,
  getPlace,
  getSpotAt,
  getStart,
  getSuggestedRoute,
  places,
  routes,
  stretches,
  type Step,
} from './trailNetwork';
import { getTrailCoordinates } from './trails';
import { describeDirection, getAnglesAhead, getTurns } from './turns';
import {
  buildWalk,
  getLine,
  getLineSections,
  getMainSections,
  getPointAt,
  getSecondsLeft,
  getTrailSections,
  reverseSteps,
  type Walk,
} from './walk';
import { describeSteepness, formatWalkingTime, getReversedName } from './walkText';
import { findWay, findWays, pickClubhouse } from './wayBack';

const walkOf = (id: string) => buildWalk(getSuggestedRoute(id)!.steps);
const spotOf = (id: string) => getSpotAt(getPlace(id).junction);
/** Part of the way along a trail. */
const onTrail = (id: string, fraction = 0.5) => {
  const points = getTrailCoordinates(id);
  return findSpot(points[Math.floor((points.length - 1) * fraction)]!)!;
};
const minutes = (walk: Walk) => walk.seconds / 60;

/** Walks from one distance to another, telling the app every few metres. */
function walkAlong(walk: Walk, from: number, to: number, progress: Progress = START): Progress {
  const step = Math.sign(to - from) * 8;
  for (let at = from; Math.abs(to - at) > 8; at += step) {
    progress = advance(walk, progress, getPointAt(walk, at));
  }
  return advance(walk, progress, getPointAt(walk, to));
}

describe('suggested routes', () => {
  test.each(routes.map((route) => [route.id, route] as const))('%s starts and ends at its place', (_, route) => {
    const { junction } = getPlace(route.placeId);
    expect(getStart(route.steps[0]!)).toBe(junction);
    expect(getEnd(route.steps.at(-1)!)).toBe(junction);
    route.steps.slice(1).forEach((step, i) => expect(getStart(step)).toBe(getEnd(route.steps[i]!)));
  });

  test('reads its length, time and trails', () => {
    const walk = walkOf('enchanted-forest-loop');
    expect(walk.length).toBeCloseTo(4300, -2);
    expect(formatWalkingTime(walk.seconds)).toBe('1h 40min');
    expect(getMainSections(walk).map(({ trailId }) => trailId)).toEqual([
      null, // From the clubhouse to where The Link starts.
      'the-link',
      'the-switchback',
      'top-traverse',
      'enchanted-forest',
      'bruce-trail',
      'river-route',
      'to-river',
    ]);
    expect(describeSteepness(walk)).toBe('Steep for 80m');
  });

  test('has no jumps in it', () => {
    for (const { steps } of routes) {
      const { points } = buildWalk(steps);
      points.slice(1).forEach((point, i) => {
        const gap = distanceBetween(points[i]!, point);
        expect(Math.abs(gap - (point.distance - points[i]!.distance))).toBeLessThan(12);
      });
    }
  });

  test('is the same length and has the same trails the other way round', () => {
    const { steps } = getSuggestedRoute('sweet-steeps-loop')!;
    const [there, back] = [buildWalk(steps), buildWalk(reverseSteps(steps))];
    expect(back.length).toBeCloseTo(there.length);
    expect(back.steep).toHaveLength(there.steep.length);
    expect(back.steep[0]!.isDrop).toBe(!there.steep.at(-1)!.isDrop);
    expect(getReversedName('Blue Up, Orange Down')).toBe('Orange Up, Blue Down');
    expect(getReversedName('Shortcut Loop')).toBe('Shortcut Loop');
  });

  test('takes as long in parts as it does in one go', () => {
    const walk = walkOf('whole-bluff');
    expect(getSecondsLeft(walk, 0)).toBeCloseTo(walk.seconds);
    expect(getSecondsLeft(walk, walk.length)).toBe(0);
    expect(getSecondsLeft(walk, walk.length / 2)).toBeLessThan(walk.seconds * 0.7);
    expect(getLine(walk, 1000, 2000).length).toBeGreaterThan(5);
    expect(getTrailSections(walk).at(-1)!.end).toBeCloseTo(walk.length);
  });
});

describe('way back', () => {
  test('goes to the clubhouse for the trails they are on', () => {
    expect(pickClubhouse(onTrail('the-switchback', 1)).id).toBe('alpine');
    expect(pickClubhouse(onTrail('ridge-run')).id).toBe('alpine');
    expect(pickClubhouse(onTrail('backstairs')).id).toBe('craigleith');
    expect(pickClubhouse(onTrail('south-ascent')).id).toBe('craigleith');
    expect(pickClubhouse(onTrail('yellow-trail')).id).toBe('georgian-peaks');
  });

  test('offers a gentler way where the quickest is very steep', () => {
    const { quickest, gentler } = findWays(onTrail('ridge-run', 1), spotOf('alpine'));
    expect(describeSteepness(quickest)).toMatch(/^Very steep for \d+m, downhill$/);
    expect(gentler!.seconds).toBeGreaterThan(quickest.seconds);
    expect(describeSteepness(gentler!)).not.toMatch('Very steep');
  });

  test('knows which ground is walked twice, and when it no longer is', () => {
    const walk = buildWalk(getSuggestedRoute('northside-and-back')!.steps);
    const meters = (from: number, isRepeat: boolean) =>
      getLineSections(walk, from)
        .filter((section) => section.isRepeat === isRepeat)
        .reduce((sum, { start, end }) => sum + end - start, 0);
    expect(meters(0, true)).toBeCloseTo(walk.length / 2);
    expect(meters(walk.length / 2, true)).toBe(0);
    expect(meters(walk.length / 2, false)).toBeCloseTo(walk.length / 2);
  });

  test('offers one that is much longer, as long as it is worth it', () => {
    const { quickest, gentler } = findWays(
      findSpot({ latitude: 44.5202, longitude: -80.359 }, 100)!,
      spotOf('alpine')
    );
    expect(formatWalkingTime(quickest.seconds)).toBe('20min');
    expect(formatWalkingTime(gentler!.seconds)).toBe('1h 10min');
    expect(describeSteepness(gentler!)).not.toMatch('Very steep');
  });

  test('offers no gentler way when nothing is steep', () => {
    expect(findWays(onTrail('northside-trail'), spotOf('alpine')).gentler).toBeNull();
  });

  test('starts and ends exactly where it should, from anywhere to anywhere', () => {
    const spots = stretches.flatMap(({ trailIds, length }, stretch) =>
      trailIds.some((id) => /georgian-trail|nipissing/.test(id)) || stretch % 4 !== 0
        ? []
        : [{ stretch, along: length * 0.3 }]
    );
    const at = ({ stretch, along }: { stretch: number; along: number }) =>
      getPointAt(buildWalk([[stretch, 1]]), along);
    for (const from of spots) {
      for (const to of [...places.map((place) => spotOf(place.id)), spots[7]!, from]) {
        const walk = findWay(from, to);
        expect(distanceBetween(walk.points[0]!, at(from))).toBeLessThan(2);
        expect(distanceBetween(walk.points.at(-1)!, at(to))).toBeLessThan(2);
        walk.parts.slice(1).forEach((part, i) => {
          expect(part.stretch === walk.parts[i]!.stretch).toBe(false);
        });
      }
    }
  });

  test('goes straight along the trail to a spot on the same stretch', () => {
    const stretch = stretches.findIndex(({ length, from, to }) => length > 300 && from !== to);
    const walk = findWay({ stretch, along: 200 }, { stretch, along: 50 });
    expect(walk.length).toBeCloseTo(150);
    expect(walk.parts).toHaveLength(1);
    expect(walk.parts[0]!.direction).toBe(-1);
  });

  test('is quicker than any suggested route home', () => {
    const route = walkOf('loree-forest-long-way');
    for (let at = 200; at < route.length; at += 700) {
      const way = findWay(findSpot(getPointAt(route, at))!, spotOf('alpine'));
      expect(minutes(way)).toBeLessThan(getSecondsLeft(route, at) / 60 + 0.5);
    }
  });

  test('has nothing for someone who is not on the trails', () => {
    expect(findSpot({ latitude: 44.6, longitude: -80.3 }, 100)).toBeNull();
  });
});

describe('turns', () => {
  const describeTurns = (walk: Walk) => getTurns(walk).map(({ words, name }) => `${words} ${name}`);

  test('says where to go on a route', () => {
    expect(describeTurns(walkOf('shortcut-loop'))).toMatchInlineSnapshot(`
[
  "Sharp right onto Shortcut",
  "Slight right onto Northside Trail",
  "Right onto South path",
]
`);
    expect(describeTurns(walkOf('enchanted-forest-loop'))).toMatchInlineSnapshot(`
[
  "Straight on to The Link",
  "Slight left, still on The Link",
  "Slight left onto Ski Across",
  "Right onto The Switchback",
  "Keep right on The Switchback",
  "Right onto Top Traverse",
  "Keep right onto Enchanted Forest",
  "Keep left on Enchanted Forest",
  "Right onto Bruce Trail",
  "Slight left, still on Bruce Trail",
  "Slight right onto River Route",
  "Slight right, still on River Route",
  "Keep right onto River path",
]
`);
  });

  test('names a direction by the other trails there, and not only by the angle', () => {
    // Both bend left, and "left" is the one that goes further left.
    expect(describeDirection(-51, [-78])!.words).toBe('Slight left');
    expect(describeDirection(-78, [-51])!.words).toBe('Left');
    expect(describeDirection(-51, [100])!.words).toBe('Slight left');
    expect(describeDirection(-10, [25])!.words).toBe('Keep left');
    expect(describeDirection(0, [-90, 90])!.words).toBe('Straight');
    expect(describeDirection(100, [95, 105])).toBeNull();
  });

  test('never uses words that fit another trail as well, at any junction', () => {
    const MEANT: Record<string, number> = {
      straight: 0,
      'slight-left': -45,
      'slight-right': 45,
      left: -90,
      right: 90,
      'sharp-left': -150,
      'sharp-right': 150,
    };
    const apart = (a: number, b: number) => Math.abs(((((a - b + 180) % 360) + 360) % 360) - 180);
    let unclear = 0;
    let count = 0;
    stretches.forEach((_, stretch) => {
      for (const from of [[stretch, 1], [stretch, -1]] as const) {
        for (const to of getExits(getEnd(from))) {
          if (to[0] === stretch) continue;
          count++;
          const walk = buildWalk([from, to]);
          const { angle, others } = getAnglesAhead(walk, walk.parts[0]!, walk.parts[1]!);
          const rivals = others.filter((other) => apart(other, angle) >= 10);
          const [turn] = getTurns(walk);
          const { icon, words } = turn ?? { icon: 'straight', words: '' };
          if (icon === 'junction') unclear++;
          else if (/^Keep left/.test(words)) {
            for (const rival of rivals) if (Math.abs(rival) < 100) expect(rival).toBeGreaterThan(angle);
          } else if (/^Keep right/.test(words)) {
            for (const rival of rivals) if (Math.abs(rival) < 100) expect(rival).toBeLessThan(angle);
          } else {
            for (const rival of rivals) {
              expect(apart(rival, MEANT[icon]!)).toBeGreaterThan(apart(angle, MEANT[icon]!) + 14);
            }
          }
        }
      }
    });
    expect(unclear / count).toBeLessThan(0.01);
    for (const { steps } of routes) {
      for (const way of [steps, reverseSteps(steps)]) {
        expect(getTurns(buildWalk(way)).some(({ icon }) => icon === 'junction')).toBe(false);
      }
    }
  });

  test('says to turn round at the end of a there-and-back', () => {
    const walk = walkOf('northside-and-back');
    const turn = getTurns(walk).find(({ icon }) => icon === 'back')!;
    expect(turn.words).toBe('Turn round, back along');
    expect(turn.distance).toBeCloseTo(walk.length / 2, -1);
  });

  test('mentions every change of trail, in both directions', () => {
    for (const { steps } of routes) {
      for (const way of [steps, reverseSteps(steps)] satisfies Step[][]) {
        const walk = buildWalk(way);
        const turns = getTurns(walk);
        for (const { start } of getTrailSections(walk).slice(1)) {
          expect(turns.some(({ distance }) => Math.abs(distance - start) < 1)).toBe(true);
        }
      }
    }
  });
});

describe('progress', () => {
  test('follows someone all the way along every route, in both directions', () => {
    for (const { steps } of routes) {
      for (const way of [steps, reverseSteps(steps)]) {
        const walk = buildWalk(way);
        let progress = START;
        for (let at = 0; at < walk.length; at += 10) {
          progress = advance(walk, progress, getPointAt(walk, at));
          // Right after turning round, the way out and the way back are the same place.
          expect(Math.abs(progress.distance - at)).toBeLessThan(50);
        }
      }
    }
  });

  test('copes with poor GPS', () => {
    const walk = walkOf('ridge-run-and-crossover');
    let progress = START;
    for (let at = 0; at < walk.length; at += 10) {
      const { latitude, longitude } = getPointAt(walk, at);
      const wobble = { latitude: Math.sin(at) * 0.00015, longitude: Math.cos(at * 1.7) * 0.0002 };
      progress = advance(walk, progress, {
        latitude: latitude + wobble.latitude,
        longitude: longitude + wobble.longitude,
      });
      expect(progress.isOffLine).toBe(false);
      expect(Math.abs(progress.distance - at)).toBeLessThan(70);
    }
  });

  test('heads home when they turn back early on a there-and-back', () => {
    const walk = walkOf('river-route-and-back');
    const progress = walkAlong(walk, 900, 700, walkAlong(walk, 0, 900));
    expect(Math.abs(walk.length - 700 - progress.distance)).toBeLessThan(25);
  });

  test('goes back along a loop with someone who forgot something', () => {
    const walk = walkOf('loree-from-georgian-peaks');
    const progress = walkAlong(walk, 1500, 1300, walkAlong(walk, 0, 1500));
    expect(Math.abs(1300 - progress.distance)).toBeLessThan(25);
  });

  test('finds them again after a long gap', () => {
    const walk = walkOf('enchanted-forest-loop');
    const progress = walkAlong(walk, 2500, 2600, walkAlong(walk, 0, 600));
    expect(Math.abs(2600 - progress.distance)).toBeLessThan(15);
  });

  test('notices when they leave the line, and when they are back on it', () => {
    const walk = walkOf('across-craigleith-and-back');
    let progress = walkAlong(walk, 0, 400);
    const { latitude, longitude } = getPointAt(walk, 400);
    progress = advance(walk, progress, { latitude: latitude + 0.002, longitude });
    expect(progress.isOffLine).toBe(true);
    expect(progress.offset).toBeGreaterThan(100);
    expect(progress.distance).toBeCloseTo(400, -2);
    expect(walkAlong(walk, 400, 450, progress).isOffLine).toBe(false);
  });
});
