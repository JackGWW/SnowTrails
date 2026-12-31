import type { LatLng } from '../types';
import { bearingBetween, distanceBetween } from './geo';
import { getEnd, getExits, getStretchPoints, getWalkingName, type Step } from './trailNetwork';
import { getPointAt, type Walk, type WalkPart } from './walk';

/** How far before and after a junction to look at which way the trail goes. */
const REACH_METERS = 28;
/** Ways to go on at a junction, by the angle that people think of when they hear it. */
const DIRECTIONS = [
  { icon: 'straight', words: 'Straight', angle: 0 },
  { icon: 'slight-left', words: 'Slight left', angle: -45 },
  { icon: 'slight-right', words: 'Slight right', angle: 45 },
  { icon: 'left', words: 'Left', angle: -90 },
  { icon: 'right', words: 'Right', angle: 90 },
  { icon: 'sharp-left', words: 'Sharp left', angle: -150 },
  { icon: 'sharp-right', words: 'Sharp right', angle: 150 },
] as const satisfies { icon: TurnIcon; words: string; angle: number }[];
/** Words are only clear if they fit the way to go this much better than any other trail. */
const CLEAR_DEGREES = 15;
/** Words that are further off than this from how the trail really goes are wrong by themselves. */
const MAX_OFF_DEGREES = 45;
/** Trails that start out as close together as this share a path at first, and only then divide. */
const SAME_PATH_DEGREES = 10;
/** Trails that lead further aside than this aren't part of a fork. */
const FORK_DEGREES = 50;
/** "Keep left" also goes for a trail that is this much to the right, if the other is more so. */
const STRAIGHT_DEGREES = 22;
/** A trail that bends more than this at a junction doesn't seem to just carry on. */
const BEND_DEGREES = 35;
/** A phone's compass can't tell trails apart that are any closer together than this. */
const MIN_APART_DEGREES = 60;

export type TurnIcon =
  | 'left'
  | 'right'
  | 'slight-left'
  | 'slight-right'
  | 'sharp-left'
  | 'sharp-right'
  | 'straight'
  | 'back'
  /** Where several trails go much the same way, so that no arrow would tell them apart. */
  | 'junction';

export interface Turn {
  /** Metres from the start of the walk. */
  distance: number;
  icon: TurnIcon;
  /** Followed by the name of the trail, such as "Left onto". */
  words: string;
  name: string;
  /** Whether it is about staying on the trail that they are on. */
  isSameTrail: boolean;
  /** Compass bearing to go on in, or null if a compass could point them along another trail. */
  bearing: number | null;
}

/** From -180 to 180. */
export const wrapAngle = (degrees: number) => ((((degrees + 180) % 360) + 360) % 360) - 180;

/** The point that far along a stretch from the junction that a step sets off from. */
function lookAhead([stretch, direction]: Step, junction: LatLng): LatLng {
  const points = getStretchPoints(stretch);
  const ordered = direction === 1 ? points : points.toReversed();
  return (
    ordered.find((point) => distanceBetween(junction, point) >= REACH_METERS) ?? ordered.at(-1)!
  );
}

const isSameStep = (a: Step, b: Step) => a[0] === b[0] && a[1] === b[1];
const toStep = ({ stretch, direction }: WalkPart): Step => [stretch, direction];

const getAngleBetween = (a: number, b: number) => Math.abs(wrapAngle(a - b));

/** How much better a direction fits the way to go than any of the other trails there. */
const getClearness = (direction: number, angle: number, others: number[]) =>
  Math.min(...others.map((other) => getAngleBetween(other, direction))) -
  getAngleBetween(angle, direction);

/** Which side to keep to, where the trail divides into some that all lead more or less ahead. */
function getForkSide(angle: number, others: number[]): 'left' | 'right' | null {
  const isAhead = (other: number) => Math.abs(other) < FORK_DEGREES;
  if (!isAhead(angle) || !others.some(isAhead)) return null;
  // Someone who keeps left takes the leftmost of all, including one that leads aside.
  const beside = others.filter((other) => Math.abs(other) < 100);
  if (angle < STRAIGHT_DEGREES && beside.every((other) => other > angle)) return 'left';
  if (angle > -STRAIGHT_DEGREES && beside.every((other) => other < angle)) return 'right';
  return null;
}

/**
 * What to call the way to go at a junction. The angle alone won't do: "left" is wrong for a trail
 * that bends left where another one goes further left. So these are the words closest to how the
 * trail goes that don't fit another trail as well, or null if there are none.
 */
export function describeDirection(
  angle: number,
  others: number[]
): { icon: TurnIcon; words: string } | null {
  const side = getForkSide(angle, others);
  if (side) return { icon: `slight-${side}`, words: `Keep ${side}` };
  return (
    DIRECTIONS.filter((direction) => getAngleBetween(angle, direction.angle) <= MAX_OFF_DEGREES)
      .sort((a, b) => getAngleBetween(angle, a.angle) - getAngleBetween(angle, b.angle))
      .find(({ angle: direction }) => getClearness(direction, angle, others) >= CLEAR_DEGREES) ??
    null
  );
}

/** The ways to go on from the end of a step, in degrees from straight ahead. */
export function getAnglesAhead(walk: Walk, from: WalkPart, to: WalkPart) {
  const junction = getPointAt(walk, to.start);
  const before = getPointAt(walk, Math.max(0, to.start - REACH_METERS));
  const arrival = bearingBetween(before, junction);
  const angleTo = (step: Step) =>
    wrapAngle(bearingBetween(junction, lookAhead(step, junction)) - arrival);
  const cameFrom: Step = [from.stretch, from.direction === 1 ? -1 : 1];
  return {
    arrival,
    angle: angleTo(toStep(to)),
    others: getExits(getEnd(toStep(from)))
      .filter((step) => !isSameStep(step, toStep(to)) && !isSameStep(step, cameFrom))
      .map(angleTo),
    back: angleTo(cameFrom),
  };
}

function getTurn(walk: Walk, from: WalkPart, to: WalkPart): Turn | null {
  const name = getWalkingName(to.trailId);
  const distance = to.start;
  if (from.stretch === to.stretch && from.direction !== to.direction) {
    return {
      distance,
      icon: 'back',
      words: 'Turn round, back along',
      name,
      isSameTrail: true,
      bearing: null,
    };
  }

  const { arrival, angle, others, back } = getAnglesAhead(walk, from, to);
  const isSameTrail = name === getWalkingName(from.trailId);
  const rivals = others.filter((other) => getAngleBetween(other, angle) >= SAME_PATH_DEGREES);
  const seemsToCarryOn =
    rivals.length === 0 ||
    (Math.abs(angle) < BEND_DEGREES && getClearness(0, angle, rivals) >= CLEAR_DEGREES);
  if (isSameTrail && seemsToCarryOn) return null;

  const isApart = [...others, back].every(
    (other) => getAngleBetween(other, angle) >= MIN_APART_DEGREES
  );
  const turn = { distance, name, isSameTrail, bearing: isApart ? arrival + angle : null };
  const direction = describeDirection(angle, rivals);
  if (!direction) {
    // Any direction would lead some people along another trail, so leave it to the name.
    return { ...turn, icon: 'junction', words: isSameTrail ? 'Stay on' : 'Look for' };
  }
  const { icon, words } = direction;
  if (icon === 'straight') {
    return { ...turn, icon, words: isSameTrail ? 'Straight on along' : 'Straight on to' };
  }
  const isKeeping = words.startsWith('Keep');
  const joined = isSameTrail ? (isKeeping ? ' on' : ', still on') : ' onto';
  return { ...turn, icon, words: `${words}${joined}` };
}

/**
 * Where someone following a walk has to be told something: where the trail's name changes, where it
 * bends at a fork, and where another trail goes straighter on than theirs.
 */
export function getTurns(walk: Walk): Turn[] {
  return walk.parts.slice(1).flatMap((part, i) => getTurn(walk, walk.parts[i]!, part) ?? []);
}
