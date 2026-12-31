import type { Coordinate, LatLng } from '../types';
import { distanceBetween } from '../utils/geo';
import {
  advance,
  BEGUN_METERS,
  move,
  ON_LINE_METERS,
  STANDING_STILL,
  START,
  startAt,
  type Movement,
  type Progress,
} from '../utils/progress';
import {
  findSpot,
  getPlace,
  getSpotAt,
  getSuggestedRoute,
  places,
  type Spot,
  type SuggestedRoute,
} from '../utils/trailNetwork';
import { getTurns, wrapAngle, type Turn } from '../utils/turns';
import { buildWalk, getPointAt, reverseSteps, type Walk } from '../utils/walk';
import { findRejoin, findWay, findWays, pickClubhouse, type Ways } from '../utils/wayBack';
import { OffRouteWatch } from './OffRouteWatch';
import type { track as trackEvent } from './telemetry';

/** Someone this close to a trail can be shown a way along it. */
const NEAR_TRAIL_METERS = 100;
/** From further away than that, the way back starts with an arrow straight to the nearest trail. */
const POINT_TO_TRAIL_METERS = 1000;
/** Another trail has to be this much nearer, or the arrow could go back and forth between two. */
const NEARER_METERS = 20;
/** A way back that is any shorter isn't worth drawing. */
const THERE_METERS = 60;
/** A recording that started this close to a place started at that place. */
const SAME_PLACE_METERS = 80;
/** The compass is never quite still. */
const MIN_HEADING_CHANGE = 3;
/** Someone this close to where a route starts can set off on it. */
const AT_START_METERS = 100;
/** GPS rarely gets to the very end. */
const ARRIVED_METERS = 25;
/** After this much of the way back, they have given up the route that they were on. */
const COMMITTED_METERS = 30;
/** Someone who leaves the route this close to its end is done with it. */
const NEARLY_DONE_METERS = 150;

/** A suggested route, in the direction that it is to be walked. */
export interface RouteChoice {
  route: SuggestedRoute;
  isReversed: boolean;
}

export interface Destination {
  /** A place's id, or `start` for where the recording started. */
  id: string;
  name: string;
  spot: Spot;
}

interface Option {
  destination: Destination;
  seconds: number;
}

/** A way to walk, and how far along it they are. */
export interface Leg {
  walk: Walk;
  turns: Turn[];
  progress: Progress;
  /** Where it ends, as in "Keep going to Alpine". */
  destination: string;
  /** Whether they were off the trails, and still have to get to where it starts. */
  isAway: boolean;
}

/** The way to a route: to its start, or back onto it after they left it. */
type Approach = Leg & { to: 'start' | 'route' };

export type Line = Leg &
  (
    | {
        kind: 'route';
        choice: RouteChoice;
        /** What they are walking for now, if they aren't on the route. */
        approach: Approach | null;
        /** Stays true if they walk part of it again afterwards. */
        hasFinished: boolean;
      }
    | {
        kind: 'back';
        to: Destination;
        ways: Ways;
        isGentle: boolean;
        /** Where else it could go, as of when it was drawn. */
        options: Option[];
        /** The route that they were following, until they have set off on the way back. */
        replaced: Line | null;
      }
  );

type RouteLine = Extract<Line, { kind: 'route' }>;

/**
 * Whether they set off away from a way that started where they were. They are on another trail by
 * now, so it has to start from there.
 */
function hasWalkedAway({ nearest, offset }: Progress, position: LatLng): boolean {
  if (nearest > NEARER_METERS || offset < NEARER_METERS) return false;
  const spot = findSpot(position, NEAR_TRAIL_METERS);
  return spot !== null && spot.offset < offset - NEARER_METERS;
}

/** How someone would set off on a route from where they are. */
export type RouteStart =
  | { from: 'start' }
  /** They are on it already, that many metres along. */
  | { from: 'here'; distance: number }
  /** They have to get to its start first. */
  | { from: 'elsewhere'; way: Walk };

export interface GuideState {
  /** The route whose details are open. */
  viewed: RouteChoice | null;
  /** The route that is only drawn on the map, to look at. */
  shown: RouteChoice | null;
  /** The route or the way back that they are following. */
  line: Line | null;
  position: Position | null;
  /** Null without a compass, or while there is no telling from it. */
  heading: Heading | null;
}

/** Where they are, and within how many metres of that, if the phone says. */
export type Position = LatLng & { accuracy?: number | null };

/** Which way the phone points, according to its compass. */
export interface Heading {
  /** Degrees clockwise from true north. */
  bearing: number;
  /** Good enough to tell ahead from behind, but not one trail from another. */
  isRough: boolean;
}

interface SavedRoute {
  id: string;
  isReversed: boolean;
  distance: number;
  /** Older versions of the app didn't save these. */
  joinedAt?: number;
  reached?: number;
  hasFinished: boolean;
  /** Whether they were still on the way to its start. */
  isComing: boolean;
}

interface Dependencies {
  isRecording: () => boolean;
  /** Where the recording in progress started. */
  getRecordingStart: () => LatLng | null;
  track: typeof trackEvent;
  /** Keeps the route that goes with a recording, in case the app is closed during the hike. */
  storage: { get: () => string | null; set: (value: string | null) => void };
  /** Tells them that they left the route, and takes that back once it no longer matters. */
  offRoute: { notify: () => void; clear: () => void };
}

export const getChosenWalk = ({ route, isReversed }: RouteChoice): Walk =>
  buildWalk(isReversed ? reverseSteps(route.steps) : route.steps);

/** Null if they aren't on the trails, so that there is no telling them the way. */
export function getRouteStart(choice: RouteChoice, position: LatLng | null): RouteStart | null {
  if (!position) return null;
  const walk = getChosenWalk(choice);
  if (distanceBetween(getPointAt(walk, 0), position) < AT_START_METERS) return { from: 'start' };
  const spot = findSpot(position, NEAR_TRAIL_METERS);
  if (!spot) return null;

  const { nearest, offset } = advance(walk, START, position);
  // Not on its way home: there would be too little left of it.
  if (offset <= ON_LINE_METERS) {
    return { from: 'here', distance: nearest };
  }
  const start = getSpotAt(getPlace(choice.route.placeId).junction);
  return { from: 'elsewhere', way: findWay(spot, start) };
}

/**
 * Knows which route or way back someone is following, and how far along it they are. Like Recorder,
 * it is outside React, so that it keeps up while the phone is locked.
 */
export class RouteGuide {
  private state: GuideState = {
    viewed: null,
    shown: null,
    line: null,
    position: null,
    heading: null,
  };
  private movement: Movement = STANDING_STILL;
  private savedDistance = 0;
  private offRouteWatch = new OffRouteWatch();
  /** They were on the way to the start when the app was closed. It takes a position to go on. */
  private wasComing = false;
  private readonly subscribers = new Set<() => void>();

  private readonly deps: Dependencies;

  constructor(deps: Dependencies) {
    this.deps = deps;
  }

  readonly subscribe = (onChange: () => void) => {
    this.subscribers.add(onChange);
    return () => {
      this.subscribers.delete(onChange);
    };
  };

  readonly getState = () => this.state;

  private setState(change: Partial<GuideState>) {
    this.state = { ...this.state, ...change };
    this.subscribers.forEach((notify) => notify());
  }

  view(choice: RouteChoice) {
    this.setState({ viewed: choice });
  }

  closeView() {
    this.setState({ viewed: null });
  }

  /** Draws a route on the map without following it, in place of the line that was there. */
  show(choice: RouteChoice) {
    this.trackStop();
    this.setLine(null, { shown: choice, viewed: null });
  }

  clearShown() {
    this.setState({ shown: null });
  }

  /** Follows a route from where they are, or shows them the way to its start first. */
  startRoute(choice: RouteChoice) {
    const start = getRouteStart(choice, this.state.position) ?? { from: 'start' };
    this.followRoute(choice, startAt(start.from === 'here' ? start.distance : 0, this.movement), {
      wayToStart: start.from === 'elsewhere' ? start.way : undefined,
    });
    this.deps.track('route_started', {
      route_id: choice.route.id,
      is_reversed: choice.isReversed,
      from: start.from,
    });
  }

  /** They started recording by themselves, at or on the route that is on the map. */
  startShown() {
    const { shown, viewed, line, position } = this.state;
    // With its page open, the button there starts it.
    if (!shown || viewed || line) return;
    const start = getRouteStart(shown, position);
    if (start && start.from !== 'elsewhere') this.startRoute(shown);
  }

  followRoute(
    choice: RouteChoice,
    progress = startAt(0, this.movement),
    {
      wayToStart,
      hasFinished = false,
      isComing = false,
    }: { wayToStart?: Walk; hasFinished?: boolean; isComing?: boolean } = {}
  ) {
    const leg = this.createLeg(getChosenWalk(choice), getPlace(choice.route.placeId).name);
    this.offRouteWatch = new OffRouteWatch();
    this.wasComing = isComing;
    this.setLine(
      {
        ...leg,
        kind: 'route',
        choice,
        progress,
        approach: wayToStart ? this.createApproach(wayToStart, 'start') : null,
        hasFinished,
      },
      { viewed: null, shown: null }
    );
  }

  private createLeg(walk: Walk, destination: string): Leg {
    return {
      walk,
      turns: getTurns(walk),
      progress: { ...START, movement: this.movement },
      destination,
      isAway: false,
    };
  }

  private createApproach(walk: Walk, to: Approach['to']): Approach {
    return { ...this.createLeg(walk, to === 'start' ? 'the start' : 'your route'), to };
  }

  /** Picks up the route that went with a recording, after the app was closed. */
  resumeRoute() {
    if (this.state.line) return;
    const saved = this.deps.storage.get();
    if (!saved) return;
    const { id, isReversed, distance, joinedAt, reached, hasFinished, isComing } = JSON.parse(
      saved
    ) as SavedRoute;
    const route = getSuggestedRoute(id);
    if (!route) return;
    const progress = {
      ...startAt(distance, this.movement),
      joinedAt: joinedAt ?? 0,
      reached: reached ?? distance,
    };
    this.followRoute({ route, isReversed }, progress, { hasFinished, isComing });
  }

  /** The nearest place on the trails, or null if they are nowhere near them. */
  getSpot() {
    const { position } = this.state;
    return position && findSpot(position, POINT_TO_TRAIL_METERS);
  }

  /** Where the way back can go. The first is where it goes unless they pick another. */
  getDestinations(from: Spot): Destination[] {
    const start = this.deps.getRecordingStart();
    const startSpot = start && findSpot(start, NEAR_TRAIL_METERS);
    const others = places
      .map(({ id, name, junction }): Destination => ({ id, name, spot: getSpotAt(junction) }))
      .filter(({ spot }) => !startSpot || findWay(startSpot, spot).length > SAME_PLACE_METERS);
    if (startSpot) return [{ id: 'start', name: 'your start', spot: startSpot }, ...others];

    const clubhouse = pickClubhouse(from).id;
    return others.sort((a, b) => Number(b.id === clubhouse) - Number(a.id === clubhouse));
  }

  /** Their start comes first, and the others follow by how long they take. */
  private getOptions(from: Spot): Option[] {
    return this.getDestinations(from)
      .map((destination) => ({ destination, seconds: findWay(from, destination.spot).seconds }))
      .sort((a, b) => {
        const isStart = (option: Option) => Number(option.destination.id === 'start');
        return isStart(b) - isStart(a) || a.seconds - b.seconds;
      });
  }

  /** Draws the way back, from where they are now. */
  goBack({ to, isGentle = false }: { to?: Destination; isGentle?: boolean } = {}):
    | 'shown'
    | 'off-trails'
    | 'there' {
    const spot = this.getSpot();
    if (!spot) {
      this.deps.track('way_back_refused', { reason: 'off-trails' });
      return 'off-trails';
    }
    const destination = to ?? this.getDestinations(spot)[0]!;
    if (!this.drawWayBack(spot, destination, isGentle)) return 'there';
    this.deps.track('way_back_shown', {
      destination: destination.id,
      is_gentle: isGentle,
      was_chosen: to !== undefined,
      is_off_trails: spot.offset > NEAR_TRAIL_METERS,
    });
    return 'shown';
  }

  private drawWayBack(
    spot: Spot & { offset: number },
    to: Destination,
    isGentle: boolean
  ): boolean {
    const ways = findWays(spot, to.spot);
    const walk = (isGentle && ways.gentler) || ways.quickest;
    const isAway = spot.offset > NEAR_TRAIL_METERS;
    if (walk.length < THERE_METERS && !isAway) return false;
    const { line } = this.state;
    const leg = this.createLeg(walk, to.name);
    this.setLine({
      ...leg,
      progress: { ...leg.progress, offset: spot.offset },
      isAway,
      kind: 'back',
      to,
      ways,
      isGentle: walk === ways.gentler,
      options: this.getOptions(spot),
      replaced: line?.kind === 'back' ? line.replaced : line,
    });
    return true;
  }

  /** Takes the line off the map. If they only looked at the way back, their route comes back. */
  stopFollowing() {
    const { line } = this.state;
    if (!line) return;
    this.trackStop();
    this.setLine(line.kind === 'back' ? line.replaced : null);
  }

  private trackStop() {
    const { line } = this.state;
    if (!line) return;
    this.deps.track('following_stopped', {
      kind: line.kind,
      percent_done: Math.round((line.progress.distance / (line.walk.length || 1)) * 100),
    });
  }

  /** The recording is saved or deleted, so the hike is over. */
  endHike() {
    this.setLine(null);
  }

  /** Null while the app isn't on screen, because nobody looks at the arrow then. */
  setHeading(heading: Heading | null) {
    const { heading: previous } = this.state;
    const isSame =
      heading === null || previous === null
        ? heading === previous
        : heading.isRough === previous.isRough &&
          Math.abs(wrapAngle(heading.bearing - previous.bearing)) < MIN_HEADING_CHANGE;
    if (!isSame) this.setState({ heading });
  }

  /** `fix` is given while recording, which is when they are told if they leave the route. */
  handlePosition(position: Position, fix?: Coordinate) {
    const { line } = this.state;
    this.movement = move(this.movement, position);
    if (!line) {
      this.setState({ position });
      return;
    }
    if (line.kind === 'route') {
      const next = this.advanceRoute(line, position);
      if (fix) this.watchForLeaving(next, fix);
      this.setState({ position, line: next });
      const hasMovedOn = Math.abs(next.progress.distance - this.savedDistance) > 50;
      if (hasMovedOn || next.hasFinished !== line.hasFinished) this.save();
      return;
    }
    const progress = advance(line.walk, line.progress, position);
    const isElsewhere = progress.isOffLine || hasWalkedAway(progress, position);
    if (isElsewhere && !hasArrived(line)) {
      // They went another way, so show them the way back from there.
      const spot = findSpot(position, POINT_TO_TRAIL_METERS);
      const isNearer = spot !== null && spot.offset < progress.offset - NEARER_METERS;
      this.setState({ position });
      if (isNearer && this.drawWayBack(spot, line.to, line.isGentle)) return;
    }
    const isAway = line.isAway && progress.offset > ON_LINE_METERS;
    const replaced = progress.distance < COMMITTED_METERS ? line.replaced : null;
    this.setState({ position, line: { ...line, progress, replaced, isAway } });
  }

  /** The way to the start from where they are now. Null if they aren't on the trails. */
  private findStart(line: RouteLine, position: LatLng): RouteLine | null {
    const start = getRouteStart(line.choice, position);
    if (!start) return null;
    if (start.from === 'elsewhere') {
      return { ...line, approach: this.createApproach(start.way, 'start') };
    }
    // They got onto the route by another way.
    const distance = start.from === 'here' ? start.distance : 0;
    return { ...line, progress: startAt(distance, this.movement), approach: null };
  }

  private advanceRoute(line: RouteLine, position: LatLng): RouteLine {
    if (this.wasComing) {
      const next = this.findStart(line, position);
      this.wasComing = next === null;
      return next ?? line;
    }
    const approach = line.approach && {
      ...line.approach,
      progress: advance(line.approach.walk, line.approach.progress, position),
    };
    const isOnApproach =
      approach !== null &&
      !approach.progress.isOffLine &&
      !hasWalkedAway(approach.progress, position);
    if (approach?.to === 'start') {
      // The way there can go along the route itself, so only the start counts.
      if (hasArrived(approach)) {
        return { ...line, progress: startAt(0, this.movement), approach: null };
      }
      if (isOnApproach) return { ...line, approach };
      return this.findStart(line, position) ?? { ...line, approach };
    }

    const progress = advance(line.walk, line.progress, position);
    const hasFinished = line.hasFinished || hasArrived({ ...line, progress });
    if (progress.offset <= ON_LINE_METERS || hasArrived(line)) {
      return { ...line, progress, approach: null, hasFinished };
    }
    if (isOnApproach || !progress.isOffLine) return { ...line, progress, approach };
    // Close to the start, it is enough to point to it.
    const isNearStart = distanceBetween(getPointAt(line.walk, 0), position) < AT_START_METERS;
    if (progress.distance < BEGUN_METERS && isNearStart) return { ...line, progress, approach: null };
    const spot = findSpot(position, NEAR_TRAIL_METERS);
    const way = spot && findRejoin(spot, line.walk, progress.distance);
    // Without one, they are already at the nearest place to the route that is on a trail.
    const isWorthIt = way !== null && way.length > ARRIVED_METERS;
    return { ...line, progress, approach: isWorthIt ? this.createApproach(way, 'route') : null };
  }

  /** Tells them when they have left the route, or are back on it. */
  private watchForLeaving(
    { approach, progress, walk, choice, hasFinished }: RouteLine,
    fix: Coordinate
  ) {
    if (approach?.to === 'start' || hasFinished) return;
    // On its way home they are going the wrong way, but they haven't left it.
    const news = this.offRouteWatch.add(fix, progress.offsetFromAny);
    if (news === 'back') this.deps.offRoute.clear();
    if (news !== 'left' || walk.length - progress.distance < NEARLY_DONE_METERS) return;
    this.deps.offRoute.notify();
    this.deps.track('route_left', { route_id: choice.route.id });
  }

  private setLine(line: Line | null, change: Partial<GuideState> = {}) {
    // Not when the app was closed and has only just picked up the route again.
    if (this.state.line) this.deps.offRoute.clear();
    this.setState({ ...change, line });
    this.save();
  }

  private save() {
    const { line } = this.state;
    this.savedDistance = line?.progress.distance ?? 0;
    const saved: SavedRoute | null =
      line?.kind === 'route' && this.deps.isRecording()
        ? {
            id: line.choice.route.id,
            isReversed: line.choice.isReversed,
            distance: this.savedDistance,
            joinedAt: line.progress.joinedAt,
            reached: line.progress.reached,
            hasFinished: line.hasFinished,
            isComing: this.wasComing || line.approach?.to === 'start',
          }
        : null;
    this.deps.storage.set(saved && JSON.stringify(saved));
  }
}

/** What they are walking right now. */
export const getCurrentLeg = (line: Line): Leg =>
  (line.kind === 'route' && line.approach) || line;

export const getMetersLeft = ({ walk, progress }: Leg) => walk.length - progress.distance;
export const hasArrived = (leg: Leg) => !leg.isAway && getMetersLeft(leg) < ARRIVED_METERS;
