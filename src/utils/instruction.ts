import {
  getCurrentLeg,
  getMetersLeft,
  hasArrived,
  type GuideState,
  type Line,
} from '../services/RouteGuide';
import type { LatLng } from '../types';
import { bearingBetween, distanceBetween } from './geo';
import { TURNED_ROUND_METERS } from './progress';
import { getWalkingName } from './trailNetwork';
import { wrapAngle, type Turn, type TurnIcon } from './turns';
import { getBearingAt, getPartAt, getPointAt } from './walk';
import { formatWalkingDistance } from './walkText';

/** They have set off once they are this far along. */
const SET_OFF_METERS = 20;
/** Further than this from where a line starts, they have to get there first. */
const AT_START_METERS = 30;
/** A turn this soon after setting off is what they need to know first. */
const FIRST_TURN_METERS = 100;
/** From this close, the turn after it is more use. */
const AT_TURN_METERS = 4;
/** People stop and look round at a junction, and GPS may have them just past it already. */
const BEFORE_JUNCTION_METERS = 20;
const AFTER_JUNCTION_METERS = 10;
const AHEAD_DEGREES = 45;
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

/** What to tell someone who is following a line. */
export function getInstruction(
  line: Line,
  { position, heading }: Pick<GuideState, 'position' | 'heading'>
): Instruction {
  const leg = getCurrentLeg(line);
  const { walk, turns, progress, destination } = leg;
  if (hasArrived(line)) {
    return {
      icon: 'straight',
      pointer: null,
      words: 'You’re back at',
      name: destination,
      distance: null,
    };
  }

  /** The way they are walking will do for phones without a compass. */
  const facing = heading ?? progress.movement.bearing;
  const getAngle = (bearing: number) => (facing === null ? null : wrapAngle(bearing - facing));
  const pointTo = (what: string, from: LatLng, to: LatLng): Instruction => {
    const pointer = getAngle(bearingBetween(from, to));
    return {
      icon: 'away',
      pointer,
      words: `${what} is${describeSide(pointer)}`,
      name: `${formatWalkingDistance(distanceBetween(from, to))} away`,
      distance: null,
    };
  };

  const isOnRoute = line.kind === 'route' && leg === line;
  const isSettingOff = progress.distance < SET_OFF_METERS;
  if (position && (isSettingOff || progress.isOffLine)) {
    // A route is to be walked from its start, but any part will do of the way to somewhere.
    const isToStart = isOnRoute && isSettingOff;
    const target = getPointAt(walk, isToStart ? 0 : progress.nearest);
    if (progress.isOffLine || distanceBetween(position, target) > AT_START_METERS) {
      return pointTo(isToStart ? 'The start' : isOnRoute ? 'The route' : 'The trail', position, target);
    }
  }

  const angle = getAngle(getBearingAt(walk, progress.distance));
  const isFacingAway = angle !== null && Math.abs(angle) > BEHIND_DEGREES;
  const hasFinished = line.kind === 'route' && line.hasFinished;
  const isGoingBack = progress.metersAgainst >= TURNED_ROUND_METERS && !hasFinished;
  const trail = getWalkingName(getPartAt(walk, progress.distance).trailId);
  // People look round on the way, so after setting off it takes walking the wrong way as well.
  if (isFacingAway && (isSettingOff || isGoingBack)) {
    return {
      icon: 'back',
      pointer: null,
      words: 'Turn round and follow',
      name: trail,
      distance: null,
    };
  }

  // Left and right are for someone who faces the way they came from, which only a compass can tell.
  const junction = heading === null ? null : findJunction(turns, progress.distance);
  if (junction && junction.bearing !== null) {
    const metersLeft = junction.distance - progress.distance;
    return {
      icon: junction.icon,
      pointer: getAngle(junction.bearing),
      words: junction.isSameTrail ? 'Stay on' : 'Take',
      name: junction.name,
      distance: metersLeft > AT_TURN_METERS ? formatWalkingDistance(metersLeft) : null,
    };
  }

  const next = turns.find((turn) => turn.distance > progress.distance + AT_TURN_METERS);
  if (isSettingOff && (!next || next.distance > FIRST_TURN_METERS)) {
    return { icon: 'set-off', pointer: angle, words: 'Set off on', name: trail, distance: null };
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
