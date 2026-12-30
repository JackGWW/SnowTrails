import { getCurrentLeg, getMetersLeft, hasArrived, type Line } from '../services/RouteGuide';
import { getWalkingName } from './trailNetwork';
import type { TurnIcon } from './turns';
import { formatWalkingDistance } from './walkText';

/** They have set off once they are this far along. */
const SET_OFF_METERS = 20;
/** A turn this soon after setting off is what they need to know first. */
const FIRST_TURN_METERS = 100;
/** From this close, the turn after it is more use. */
const AT_TURN_METERS = 4;

export interface Instruction {
  icon: TurnIcon | 'off-line';
  /** Followed by the name, such as "Left onto". */
  words: string;
  name: string;
  /** How far away it is, such as "120m". Left out where it is about right here. */
  distance: string | null;
}

/** What to tell someone who is following a line. */
export function getInstruction(line: Line): Instruction {
  const leg = getCurrentLeg(line);
  const { walk, turns, progress, destination, startsBack } = leg;
  if (hasArrived(line)) {
    return { icon: 'straight', words: 'You’re back at', name: destination, distance: null };
  }
  if (progress.isOffLine) {
    return {
      icon: 'off-line',
      words: line.kind === 'route' && leg === line ? 'The route is' : 'The trails are',
      name: `${formatWalkingDistance(progress.offset)} away`,
      distance: null,
    };
  }

  const next = turns.find((turn) => turn.distance > progress.distance + AT_TURN_METERS);
  if (progress.distance < SET_OFF_METERS) {
    const name = getWalkingName(walk.parts[0]!.trailId);
    if (startsBack) return { icon: 'back', words: 'Turn round, back along', name, distance: null };
    if (!next || next.distance > FIRST_TURN_METERS) {
      return { icon: 'straight', words: 'Set off on', name, distance: null };
    }
  }
  if (next) {
    return {
      icon: next.icon,
      words: next.words,
      name: next.name,
      distance: formatWalkingDistance(next.distance - progress.distance),
    };
  }
  return {
    icon: 'straight',
    words: 'Keep going to',
    name: destination,
    distance: formatWalkingDistance(getMetersLeft(leg)),
  };
}
