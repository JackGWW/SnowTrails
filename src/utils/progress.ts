import type { LatLng } from '../types';
import { bearingBetween, distanceBetween } from './geo';
import { projectOnto } from './trailNetwork';
import { wrapAngle } from './turns';
import type { Walk } from './walk';

/** GPS among trees and the drawn trail are each off by some metres. */
export const ON_LINE_METERS = 40;
/** Someone who is no further along than this may still be wandering about the start. */
export const BEGUN_METERS = 100;
/**
 * Until then, a later part of the line may just pass by where they are, so they have to be this
 * close to it to have joined it there.
 */
const JOIN_METERS = 20;
/** Beyond this they have left the line, rather than being on it with poor GPS. */
const OFF_LINE_METERS = 60;
/** How far along the line to look for them first, since it can pass the same place twice. */
const LOOK_BACK_METERS = 100;
const LOOK_AHEAD_METERS = 250;
/** Moving less than this says nothing about which way they are going. */
const MIN_STEP_METERS = 12;
const AGAINST_DEGREES = 110;
/** After walking this far against the line, they have turned round. */
export const TURNED_ROUND_METERS = 40;
/** And after this far they mean to, although they were told that it is the wrong way. */
const TURNED_BACK_METERS = 100;
/** Someone who has walked less of a route than this can't be on their way home from it. */
const WALKED_METERS = 300;
/** A walk whose ends are this close together comes home to where it started. */
const SAME_PLACE_METERS = 50;
const AGAINST_PENALTY = 20;

/** Which way someone is moving, in the steps that GPS can tell apart. */
export interface Movement {
  /** Null until they have moved. */
  bearing: number | null;
  /** Where the next step is measured from. */
  anchor: LatLng | null;
  /** How far the last position took them, or 0 if that was too little to tell. */
  stepMeters: number;
}

export const STANDING_STILL: Movement = { bearing: null, anchor: null, stepMeters: 0 };

export function move({ bearing, anchor }: Movement, position: LatLng): Movement {
  if (!anchor) return { bearing, anchor: position, stepMeters: 0 };
  const stepMeters = distanceBetween(anchor, position);
  return stepMeters < MIN_STEP_METERS
    ? { bearing, anchor, stepMeters: 0 }
    : { bearing: bearingBetween(anchor, position), anchor: position, stepMeters };
}

/** Where someone is along a walk that they are following. */
export interface Progress {
  /** Metres from the start of the walk. */
  distance: number;
  isOffLine: boolean;
  /** How far away the line is, in metres. */
  offset: number;
  /** Where along the walk it is nearest, which is somewhere else if they left the line. */
  nearest: number;
  movement: Movement;
  /** How far they have been walking against the line. */
  metersAgainst: number;
  /** Where along the walk they started to follow it. */
  joinedAt: number;
  /** How far they have got from there without leaving any of it out. */
  reached: number;
  /** How far away any part of the line is, including parts that they can't be on yet. */
  offsetFromAny: number;
}

export const START: Progress = {
  distance: 0,
  isOffLine: false,
  offset: 0,
  nearest: 0,
  movement: STANDING_STILL,
  metersAgainst: 0,
  joinedAt: 0,
  reached: 0,
  offsetFromAny: 0,
};

/** For someone who starts to follow a walk partway. */
export const startAt = (distance: number, movement: Movement): Progress => ({
  ...START,
  distance,
  nearest: distance,
  joinedAt: distance,
  reached: distance,
  movement,
});

interface Nearest {
  distance: number;
  offset: number;
  /** Where in the walk's points it is. */
  index: number;
}
type Candidate = Nearest & { isAgainst: boolean };

const pickLowest = (candidates: Candidate[], getScore: (candidate: Candidate) => number) =>
  candidates.reduce<Candidate | null>(
    (best, candidate) => (best && getScore(best) <= getScore(candidate) ? best : candidate),
    null
  );

const comesHome = ({ points }: Walk) =>
  distanceBetween(points[0]!, points.at(-1)!) < SAME_PLACE_METERS;

/**
 * Moves someone along a walk to the position they are at now. A walk can use the same trail twice,
 * on the way out and on the way home, so a position alone doesn't say where along it they are.
 *
 * It is walked in order. So they are near where they were before, if that fits. Otherwise they may
 * have left some of it out, but nobody is on the way home of a route that they have hardly walked.
 */
export function advance(walk: Walk, previous: Progress, position: LatLng): Progress {
  const movement = move(previous.movement, position);
  const { bearing, stepMeters } = movement;
  const hasBegun = previous.distance >= BEGUN_METERS;
  const hasWalked = previous.reached - previous.joinedAt >= WALKED_METERS;
  const hasLeftOutPart = previous.distance > previous.reached;

  const everywhere = walk.points.slice(1).map((b, index): Nearest => {
    const a = walk.points[index]!;
    const { fraction, offset } = projectOnto(position, a, b);
    return { distance: a.distance + (b.distance - a.distance) * fraction, offset, index };
  });
  const latest =
    comesHome(walk) && !hasWalked
      ? Math.max(walk.length / 2, previous.distance + LOOK_AHEAD_METERS)
      : Infinity;
  const possible = everywhere.filter(({ distance }) => distance <= latest);

  const isAgainst = ({ index }: Nearest) =>
    bearing !== null &&
    Math.abs(
      wrapAngle(bearingBetween(walk.points[index]!, walk.points[index + 1]!) - bearing)
    ) > AGAINST_DEGREES;
  const stepsFrom = ({ distance }: Nearest) => Math.abs(distance - previous.distance);
  const onLine = possible
    .filter(
      (way) =>
        way.offset <= (hasBegun || stepsFrom(way) < BEGUN_METERS ? ON_LINE_METERS : JOIN_METERS)
    )
    .map((candidate): Candidate => ({ ...candidate, isAgainst: isAgainst(candidate) }));
  const penalty = (candidate: Candidate) => (candidate.isAgainst ? AGAINST_PENALTY : 0);

  const nearby = pickLowest(
    onLine.filter(
      ({ distance }) =>
        distance >= previous.distance - LOOK_BACK_METERS &&
        distance <= previous.distance + LOOK_AHEAD_METERS
    ),
    (candidate) => candidate.offset + stepsFrom(candidate) * 0.1 + penalty(candidate)
  );
  // One step that GPS got wrong doesn't undo all of it.
  const metersAgainst = nearby?.isAgainst
    ? Math.min(previous.metersAgainst + stepMeters, TURNED_BACK_METERS)
    : Math.max(0, previous.metersAgainst - 2 * stepMeters);

  // They turned back early: carry on from where the line comes home past here, if it does. If they
  // did that before and have changed their mind, the part that they left out is still to be walked.
  const canHaveTurnedTo = (way: Candidate) =>
    !way.isAgainst &&
    (hasLeftOutPart
      ? metersAgainst >= TURNED_ROUND_METERS
      : metersAgainst >= TURNED_BACK_METERS && way.distance > previous.distance);
  const turnedTo =
    nearby?.isAgainst && hasBegun
      ? pickLowest(
          onLine.filter(canHaveTurnedTo),
          (candidate) => candidate.offset + stepsFrom(candidate) * 0.01
        )
      : null;
  // The app may not have heard from them for a while.
  const anywhere = pickLowest(
    onLine,
    (candidate) => candidate.offset + stepsFrom(candidate) * 0.01 + penalty(candidate)
  );

  const offsetFromAny = Math.min(...everywhere.map(({ offset }) => offset));
  const found = turnedTo ?? nearby ?? anywhere;
  if (found) {
    const { distance, offset } = found;
    const isNext = distance <= previous.reached + LOOK_AHEAD_METERS;
    return {
      distance,
      offset,
      nearest: distance,
      isOffLine: false,
      movement,
      metersAgainst: turnedTo ? 0 : metersAgainst,
      joinedAt: Math.min(previous.joinedAt, distance),
      reached: isNext ? Math.max(previous.reached, distance) : previous.reached,
      offsetFromAny,
    };
  }
  // Where it passes here more than once, the first time is what they still have to walk.
  const { offset, distance } = possible.reduce((best, candidate) =>
    candidate.offset < best.offset - 1 ? candidate : best
  );
  return {
    ...previous,
    offset,
    nearest: distance,
    isOffLine: offset > OFF_LINE_METERS,
    movement,
    metersAgainst: 0,
    offsetFromAny,
  };
}
