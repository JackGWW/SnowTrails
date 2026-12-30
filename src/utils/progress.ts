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
}

export const START: Progress = {
  distance: 0,
  isOffLine: false,
  offset: 0,
  nearest: 0,
  movement: STANDING_STILL,
  metersAgainst: 0,
};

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

/**
 * Moves someone along a walk to the position they are at now. A walk can use the same trail twice,
 * on the way out and on the way home, so it depends on where they were and which way they are going.
 */
export function advance(walk: Walk, previous: Progress, position: LatLng): Progress {
  const movement = move(previous.movement, position);
  const { bearing, stepMeters } = movement;

  const nearest = walk.points.slice(1).map((b, index): Nearest => {
    const a = walk.points[index]!;
    const { fraction, offset } = projectOnto(position, a, b);
    return { distance: a.distance + (b.distance - a.distance) * fraction, offset, index };
  });
  const isAgainst = ({ index }: Nearest) =>
    bearing !== null &&
    Math.abs(
      wrapAngle(bearingBetween(walk.points[index]!, walk.points[index + 1]!) - bearing)
    ) > AGAINST_DEGREES;
  const hasBegun = previous.distance >= BEGUN_METERS;
  const stepsFrom = ({ distance }: Nearest) => Math.abs(distance - previous.distance);
  const onLine = nearest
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
  const metersAgainst = nearby?.isAgainst ? previous.metersAgainst + stepMeters : 0;

  // They turned back early: carry on from where the line comes home past here, if it does. Someone
  // who is only wandering about the start hasn't gone anywhere to come back from.
  const homeward =
    metersAgainst >= TURNED_ROUND_METERS && hasBegun
      ? pickLowest(
          onLine.filter((way) => !way.isAgainst),
          (candidate) => candidate.offset + stepsFrom(candidate) * 0.01
        )
      : null;
  // The app may not have heard from them for a while.
  const anywhere = pickLowest(
    onLine,
    (candidate) => candidate.offset + stepsFrom(candidate) * 0.01 + penalty(candidate)
  );

  const found = homeward ?? nearby ?? anywhere;
  if (found) {
    return {
      distance: found.distance,
      offset: found.offset,
      nearest: found.distance,
      isOffLine: false,
      movement,
      metersAgainst: homeward ? 0 : metersAgainst,
    };
  }
  const { offset, distance } = nearest.reduce((best, candidate) =>
    candidate.offset < best.offset ? candidate : best
  );
  return {
    distance: previous.distance,
    offset,
    nearest: distance,
    isOffLine: offset > OFF_LINE_METERS,
    movement,
    metersAgainst: 0,
  };
}
