import type { LatLng } from '../types';
import { bearingBetween, distanceBetween } from './geo';
import { getEnd, getExits, getStretchPoints, getWalkingName, type Step } from './trailNetwork';
import { getPointAt, type Walk, type WalkPart } from './walk';

/** How far before and after a junction to look at which way the trail goes. */
const REACH_METERS = 28;

export type TurnIcon =
  | 'left'
  | 'right'
  | 'keep-left'
  | 'keep-right'
  | 'sharp-left'
  | 'sharp-right'
  | 'straight'
  | 'back';

export interface Turn {
  /** Metres from the start of the walk. */
  distance: number;
  icon: TurnIcon;
  /** Followed by the name of the trail, such as "Left onto". */
  words: string;
  name: string;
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

function getTurn(walk: Walk, from: WalkPart, to: WalkPart): Turn | null {
  const name = getWalkingName(to.trailId);
  const distance = to.start;
  if (from.stretch === to.stretch && from.direction !== to.direction) {
    return { distance, icon: 'back', words: 'Turn round, back along', name };
  }

  const junction = getPointAt(walk, distance);
  const arrival = bearingBetween(getPointAt(walk, Math.max(0, distance - REACH_METERS)), junction);
  const angleTo = (step: Step) =>
    wrapAngle(bearingBetween(junction, lookAhead(step, junction)) - arrival);

  const angle = angleTo(toStep(to));
  const size = Math.abs(angle);
  const cameFrom: Step = [from.stretch, from.direction === 1 ? -1 : 1];
  const others = getExits(getEnd(toStep(from)))
    .filter((step) => !isSameStep(step, toStep(to)) && !isSameStep(step, cameFrom))
    .map(angleTo);
  /** Trails that could be taken for the right one, because they are as straight on, or beside it. */
  const rivals = others.filter(
    (other) =>
      Math.abs(other) < 100 && (Math.abs(other) < size + 12 || Math.abs(other - angle) < 50)
  );

  const isSameTrail = name === getWalkingName(from.trailId);
  if (isSameTrail) {
    // The trail just carries on, unless another one looks more like it does.
    const isBend = others.length > 0 && size >= 35;
    const isStraighterElsewhere =
      size > 12 && rivals.some((other) => Math.abs(other) < size);
    if (!isBend && !isStraighterElsewhere) return null;
  }

  // Between two trails that both go more or less straight on, say which of them it is.
  const isFork = rivals.length > 0 && size < 45;
  if (isFork && rivals.every((other) => other > angle)) return keep('left');
  if (isFork && rivals.every((other) => other < angle)) return keep('right');

  const side = angle > 0 ? 'right' : 'left';
  if (size < 28) {
    if (isSameTrail) return null;
    return { distance, icon: 'straight', words: 'Straight on to', name };
  }
  if (size < 45) return keep(side);
  const label = side === 'left' ? 'Left' : 'Right';
  const isSharp = size > 135;
  return {
    distance,
    icon: isSharp ? `sharp-${side}` : side,
    words: `${isSharp ? `Sharp ${side}` : label}${isSameTrail ? ', still on' : ' onto'}`,
    name,
  };

  function keep(way: 'left' | 'right'): Turn {
    return {
      distance,
      icon: `keep-${way}`,
      words: `Keep ${way}${isSameTrail ? ' on' : ' onto'}`,
      name,
    };
  }
}

/**
 * Where someone following a walk has to be told something: where the trail's name changes, where it
 * bends at a fork, and where another trail goes straighter on than theirs.
 */
export function getTurns(walk: Walk): Turn[] {
  return walk.parts.slice(1).flatMap((part, i) => getTurn(walk, walk.parts[i]!, part) ?? []);
}
