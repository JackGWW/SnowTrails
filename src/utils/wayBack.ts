import {
  getEnd,
  getExits,
  getSpotAt,
  getStart,
  places,
  stretches,
  type Place,
  type Spot,
  type Step,
} from './trailNetwork';
import { buildWalk, getSecondsLeft, getSteepLength, type Walk } from './walk';

/**
 * How much longer very steep ground seems to someone who would rather avoid it. The first may lead to
 * a detour that is too long, and then the others may still find one that avoids some of it.
 */
const GENTLE_FACTORS = [40, 10, 3];
/** A gentler way has to avoid this much very steep ground, and not take this much longer. */
const MIN_AVOIDED_METERS = 15;
const MAX_EXTRA_SECONDS = 45 * 60;
/** Most people start at Alpine, so it wins when another clubhouse is hardly any quicker. */
const PREFERRED_CLUBHOUSE = 'alpine';
const PREFERRED_MARGIN_SECONDS = 5 * 60;
/** Missing part of a route is as bad as walking half of it to get back on. */
const SKIPPED_FACTOR = 0.5;

/** How long part of a stretch takes, or seems to take. */
function getCost([stretch, direction]: Step, steepFactor: number, meters?: number): number {
  const { seconds, length, steep } = stretches[stretch]!;
  const verySteep = steep.reduce((sum, [a, b, isVery]) => sum + (isVery ? b - a : 0), 0);
  return (
    seconds[direction === 1 ? 0 : 1] *
    (1 + (steepFactor * verySteep) / (length || 1)) *
    ((meters ?? length) / (length || 1))
  );
}

/** What it costs to get to each junction from a spot, and which step gets there. */
function reachFrom(from: Spot, steepFactor: number) {
  const startLength = stretches[from.stretch]!.length;
  const costs = new Map<number, number>();
  const arrivals = new Map<number, Step>();
  const open = new Set<number>();
  const offer = (step: Step, cost: number) => {
    const junction = getEnd(step);
    if (cost >= (costs.get(junction) ?? Infinity)) return;
    costs.set(junction, cost);
    arrivals.set(junction, step);
    open.add(junction);
  };
  offer([from.stretch, 1], getCost([from.stretch, 1], steepFactor, startLength - from.along));
  offer([from.stretch, -1], getCost([from.stretch, -1], steepFactor, from.along));
  /** Reached from the first stretch, so that the way back to the start ends there. */
  const firstStep = new Map(arrivals);

  const done = new Set<number>();
  while (open.size > 0) {
    const junction = [...open].reduce((a, b) => (costs.get(b)! < costs.get(a)! ? b : a));
    open.delete(junction);
    done.add(junction);
    for (const step of getExits(junction)) {
      if (!done.has(getEnd(step))) {
        const before = costs.get(getEnd(step));
        offer(step, costs.get(junction)! + getCost(step, steepFactor));
        if (costs.get(getEnd(step)) !== before) firstStep.delete(getEnd(step));
      }
    }
  }

  return { costs, arrivals, firstStep };
}

/** The quickest way between two spots. With a `steepFactor`, very steep ground counts for more. */
export function findWay(from: Spot, to: Spot, steepFactor = 0): Walk {
  const startLength = stretches[from.stretch]!.length;
  const endLength = stretches[to.stretch]!.length;
  const { costs, arrivals, firstStep } = reachFrom(from, steepFactor);

  // The last stretch can be entered from either end, or they may be on it already.
  const lastSteps: { step: Step; meters: number }[] = [
    { step: [to.stretch, 1], meters: to.along },
    { step: [to.stretch, -1], meters: endLength - to.along },
  ];
  const options = lastSteps.map(({ step, meters }) => ({
    step,
    meters,
    cost: (costs.get(getStart(step)) ?? Infinity) + getCost(step, steepFactor, meters),
  }));
  const best = options[0]!.cost <= options[1]!.cost ? options[0]! : options[1]!;

  if (from.stretch === to.stretch) {
    const isForward = to.along >= from.along;
    const step: Step = [from.stretch, isForward ? 1 : -1];
    if (getCost(step, steepFactor, Math.abs(to.along - from.along)) <= best.cost) {
      return isForward
        ? buildWalk([step], from.along, to.along)
        : buildWalk([step], startLength - from.along, startLength - to.along);
    }
  }

  const steps: Step[] = [];
  let junction = getStart(best.step);
  while (!firstStep.has(junction)) {
    const step = arrivals.get(junction)!;
    steps.unshift(step);
    junction = getStart(step);
  }
  const first = firstStep.get(junction)!;
  const skipped = first[1] === 1 ? from.along : startLength - from.along;
  // Starting or ending right at a junction would leave a stretch with no length.
  const hasFirst = startLength - skipped > 0.5;
  const hasLast = best.meters > 0.5;
  const all = [...(hasFirst ? [first] : []), ...steps, ...(hasLast ? [best.step] : [])];
  if (all.length === 0) return buildWalk([first], skipped);
  return buildWalk(all, hasFirst ? skipped : 0, hasLast ? best.meters : Infinity);
}

export interface Ways {
  quickest: Walk;
  /** One that avoids very steep ground, if that makes a difference. */
  gentler: Walk | null;
}

export function findWays(from: Spot, to: Spot): Ways {
  const quickest = findWay(from, to);
  const steepOf = (walk: Walk) => getSteepLength(walk, { isVerySteep: true });
  const verySteep = steepOf(quickest);
  if (verySteep < MIN_AVOIDED_METERS) return { quickest, gentler: null };

  for (const factor of GENTLE_FACTORS) {
    const gentler = findWay(from, to, factor);
    const isWorthwhile =
      verySteep - steepOf(gentler) >= MIN_AVOIDED_METERS &&
      gentler.seconds - quickest.seconds < MAX_EXTRA_SECONDS;
    if (isWorthwhile) return { quickest, gentler };
  }
  return { quickest, gentler: null };
}

/**
 * The way back onto a route, for someone who left it that many metres along. That is where they left
 * it, or further on if they are taking a short cut.
 */
export function findRejoin(from: Spot, route: Walk, left: number): Walk {
  const part = route.parts.find(({ end }) => end >= left) ?? route.parts.at(-1)!;
  const along = left - part.start;
  const isForward = part.direction === 1;
  const whereLeft: Spot = {
    stretch: part.stretch,
    along: isForward ? along : stretches[part.stretch]!.length - along,
  };

  const { costs } = reachFrom(from, 0);
  const secondsLeft = getSecondsLeft(route, left);
  const best = route.parts
    .filter(({ end }) => end > left)
    .map(({ stretch, direction, end }) => {
      const junction = getEnd([stretch, direction]);
      const skipped = secondsLeft - getSecondsLeft(route, end);
      const cost = (costs.get(junction) ?? Infinity) + skipped * SKIPPED_FACTOR;
      return { spot: getSpotAt(junction), cost };
    })
    .reduce((a, b) => (b.cost < a.cost ? b : a), {
      spot: whereLeft,
      cost: findWay(from, whereLeft).seconds,
    });
  return findWay(from, best.spot);
}

/** The clubhouse for the trails that someone is on. */
export function pickClubhouse(from: Spot): Place {
  const options = places
    .filter(({ isClubhouse }) => isClubhouse)
    .map((place) => ({ place, seconds: findWay(from, getSpotAt(place.junction)).seconds }))
    .sort((a, b) => a.seconds - b.seconds);
  const quickest = options[0]!;
  const preferred = options.find(({ place }) => place.id === PREFERRED_CLUBHOUSE)!;
  return preferred.seconds - quickest.seconds < PREFERRED_MARGIN_SECONDS
    ? preferred.place
    : quickest.place;
}
