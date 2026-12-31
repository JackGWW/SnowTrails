import {
  getCurrentLeg,
  getMetersLeft,
  hasArrived,
  type GuideState,
  type Heading,
  type Leg,
  type Line,
  type Position,
} from '../services/RouteGuide';
import { bearingBetween, distanceBetween } from './geo';
import { TURNED_ROUND_METERS } from './progress';
import { getWalkingName } from './trailNetwork';
import { wrapAngle, type Turn, type TurnIcon } from './turns';
import { getBearingAt, getPartAt, getPointAt } from './walk';
import { formatWalkingDistance } from './walkText';

/** They have set off once they are this far along. */
const SET_OFF_METERS = 20;
/**
 * Further from the line than this they aren't on it yet, unless they are walking along it. With poor
 * GPS it takes twice its accuracy, because about a third of positions are further off than once.
 */
const BESIDE_METERS = 30;
/** A turn this soon after setting off is what they need to know first. */
const FIRST_TURN_METERS = 100;
/** From this close, the turn after it is more use. */
const AT_TURN_METERS = 4;
/** People stop and look round at a junction, and GPS may have them just past it already. */
const BEFORE_JUNCTION_METERS = 20;
const AFTER_JUNCTION_METERS = 10;
/** They may be this much further along the line, or less far, than GPS says. More if it is poor. */
const UNSURE_METERS = 20;
const LOOK_EVERY_METERS = 10;
const AHEAD_DEGREES = 45;
/** The phone may be held a bit askew, and trails wind. */
const ASIDE_DEGREES = 60;
const BEHIND_DEGREES = 120;

export interface Instruction {
  /** `set-off` and `away` are for when there is no telling which way they face. */
  icon: TurnIcon | 'set-off' | 'away';
  /** Where to point an arrow instead of the icon, in degrees clockwise from straight ahead. */
  pointer: number | null;
  /** Followed by the name, such as "Left onto". */
  words: string;
  name: string;
  /** How far away it is, such as "120m". Left out where it is about right here. */
  distance: string | null;
}

function describeSide(degrees: number | null): string {
  if (degrees === null) return '';
  const size = Math.abs(degrees);
  if (size < AHEAD_DEGREES) return ' ahead';
  if (size > BEHIND_DEGREES) return ' behind you';
  return degrees > 0 ? ' on your right' : ' on your left';
}

/** The turn at the junction that they are at, if they are at one. */
function findJunction(turns: Turn[], distance: number): Turn | null {
  const metersTo = (turn: Turn) => turn.distance - distance;
  return turns
    .filter(
      (turn) =>
        metersTo(turn) <= BEFORE_JUNCTION_METERS && metersTo(turn) >= -AFTER_JUNCTION_METERS
    )
    .reduce<Turn | null>(
      (best, turn) =>
        best && Math.abs(metersTo(best)) <= Math.abs(metersTo(turn)) ? best : turn,
      null
    );
}

/** Which way they face, and how that is known. */
interface Facing {
  bearing: number;
  /**
   * Only a good compass can tell trails apart. A rough one still knows ahead from behind. The way
   * they last walked will do for phones without a compass, but not once they have looked round.
   */
  source: 'compass' | 'rough-compass' | 'walking';
}

/** Everything about where someone is that decides what they are told. */
interface Situation {
  line: Line;
  /** What they are walking right now, which can be the way to the line. */
  leg: Leg;
  position: Position | null;
  facing: Facing | null;
  isSettingOff: boolean;
}

const getAngleTo = (bearing: number, { facing }: Situation) =>
  facing && wrapAngle(bearing - facing.bearing);

/**
 * How far they would have to turn to face along the line, from wherever on it they may be. The
 * smallest angle counts, so nobody is corrected for a bend that they may have reached already.
 */
function getAngleToLine(situation: Situation): number | null {
  const { walk, progress } = situation.leg;
  const unsure = Math.max(UNSURE_METERS, situation.position?.accuracy ?? 0);
  let closest = getAngleTo(getBearingAt(walk, progress.distance), situation);
  if (closest === null) return null;
  for (let meters = -unsure; meters <= unsure; meters += LOOK_EVERY_METERS) {
    const angle = getAngleTo(getBearingAt(walk, progress.distance + meters), situation)!;
    if (Math.abs(angle) < Math.abs(closest)) closest = angle;
  }
  return closest;
}

const getTrailName = ({ leg: { walk, progress } }: Situation) =>
  getWalkingName(getPartAt(walk, progress.distance).trailId);

function sayArrived({ line }: Situation): Instruction | null {
  if (!hasArrived(line)) return null;
  return {
    icon: 'straight',
    pointer: null,
    words: 'You’re back at',
    name: line.destination,
    distance: null,
  };
}

/** Points to the line while they aren't on it. */
function pointToLine(situation: Situation): Instruction | null {
  const { line, leg, position, isSettingOff } = situation;
  const { walk, progress } = leg;
  if (!position) return null;
  const isOnRoute = line.kind === 'route' && leg === line;
  // A route is to be walked from its start, but any part will do of the way to somewhere.
  const isToStart = isOnRoute && isSettingOff;
  const target = getPointAt(walk, isToStart ? 0 : progress.nearest);
  const meters = distanceBetween(position, target);

  const { bearing } = progress.movement;
  const across =
    bearing === null ? 90 : Math.abs(wrapAngle(getBearingAt(walk, progress.nearest) - bearing));
  // With poor GPS, someone who walks the way that the line goes is on it, in either direction.
  const isWalkingAlong = !isSettingOff && (across < AHEAD_DEGREES || across > 180 - AHEAD_DEGREES);
  const isClose = meters <= Math.max(BESIDE_METERS, 2 * (position.accuracy ?? 0));
  if (!progress.isOffLine && (isClose || isWalkingAlong)) return null;

  const what = isToStart ? 'The start' : isOnRoute ? 'The route' : 'The trail';
  const pointer = getAngleTo(bearingBetween(position, target), situation);
  return {
    icon: 'away',
    pointer,
    words: `${what} is${describeSide(pointer)}`,
    name: `${formatWalkingDistance(meters)} away`,
    distance: null,
  };
}

function sayTurnRound(situation: Situation): Instruction | null {
  const { line, leg, facing, isSettingOff } = situation;
  const angle = getAngleToLine(situation);
  if (angle === null || Math.abs(angle) <= BEHIND_DEGREES) return null;
  if (!isSettingOff) {
    // They can walk wherever they like after that.
    if (line.kind === 'route' && line.hasFinished) return null;
    const isWalkingBack = leg.progress.metersAgainst >= TURNED_ROUND_METERS;
    if (facing?.source === 'walking' && !isWalkingBack) return null;
  }
  return {
    icon: 'back',
    pointer: null,
    words: 'Turn round and follow',
    name: getTrailName(situation),
    distance: null,
  };
}

/** Points along the trail to take, for someone who stands at a junction and looks round. */
function pointAtJunction(situation: Situation): Instruction | null {
  const { leg, facing, isSettingOff } = situation;
  const { turns, progress } = leg;
  const isLeaving = isSettingOff || progress.metersAgainst >= TURNED_ROUND_METERS;
  if (facing?.source !== 'compass' || (isLeaving && sayTurnRound(situation))) return null;
  const junction = findJunction(turns, progress.distance);
  if (!junction || junction.bearing === null) return null;
  const metersLeft = junction.distance - progress.distance;
  return {
    icon: junction.icon,
    pointer: getAngleTo(junction.bearing, situation),
    words: junction.isSameTrail ? 'Stay on' : 'Take',
    name: junction.name,
    distance: metersLeft > AT_TURN_METERS ? formatWalkingDistance(metersLeft) : null,
  };
}

/** "Straight on" and "left" only make sense to someone who faces the way that the line goes. */
function pointAlongLine(situation: Situation): Instruction | null {
  const angle = getAngleToLine(situation);
  if (situation.facing?.source !== 'compass' || situation.isSettingOff) return null;
  if (angle === null || Math.abs(angle) <= ASIDE_DEGREES) return null;
  return {
    icon: 'straight',
    pointer: angle,
    words: 'Follow',
    name: getTrailName(situation),
    distance: null,
  };
}

function sayNextTurn(situation: Situation): Instruction {
  const { leg, isSettingOff } = situation;
  const { walk, turns, progress, destination } = leg;
  const next = turns.find((turn) => turn.distance > progress.distance + AT_TURN_METERS);
  if (isSettingOff && (!next || next.distance > FIRST_TURN_METERS)) {
    return {
      icon: 'set-off',
      pointer: getAngleTo(getBearingAt(walk, progress.distance), situation),
      words: 'Set off on',
      name: getTrailName(situation),
      distance: null,
    };
  }
  if (next) {
    return {
      icon: next.icon,
      pointer: null,
      words: next.words,
      name: next.name,
      distance: formatWalkingDistance(next.distance - progress.distance),
    };
  }
  return {
    icon: 'straight',
    pointer: null,
    words: 'Keep going to',
    name: destination,
    distance: formatWalkingDistance(getMetersLeft(leg)),
  };
}

function getFacing(leg: Leg, heading: Heading | null): Facing | null {
  if (heading) {
    return { bearing: heading.bearing, source: heading.isRough ? 'rough-compass' : 'compass' };
  }
  const { bearing } = leg.progress.movement;
  return bearing === null ? null : { bearing, source: 'walking' };
}

/**
 * What to tell someone who is following a line. The first that applies is what they need to know
 * most: a turn further on is no use to someone who isn't on the line, or faces the wrong way.
 */
export function getInstruction(
  line: Line,
  { position, heading }: Pick<GuideState, 'position' | 'heading'>
): Instruction {
  const leg = getCurrentLeg(line);
  const situation: Situation = {
    line,
    leg,
    position,
    facing: getFacing(leg, heading),
    isSettingOff: leg.progress.distance < SET_OFF_METERS,
  };
  return (
    sayArrived(situation) ??
    pointToLine(situation) ??
    pointAtJunction(situation) ??
    sayTurnRound(situation) ??
    pointAlongLine(situation) ??
    sayNextTurn(situation)
  );
}
