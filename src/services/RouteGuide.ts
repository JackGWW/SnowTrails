import type { LatLng } from '../types';
import { advance, move, STANDING_STILL, START, type Movement, type Progress } from '../utils/progress';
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
import { buildWalk, getBearingAt, reverseSteps, type Walk } from '../utils/walk';
import { findWay, findWays, pickClubhouse, type Ways } from '../utils/wayBack';
import type { track as trackEvent } from './telemetry';

/** Someone this close to a trail can be shown a way along it. */
const NEAR_TRAIL_METERS = 100;
/** A way back that is any shorter isn't worth drawing. */
const THERE_METERS = 60;
/** A recording that started this close to a place started at that place. */
const SAME_PLACE_METERS = 80;
const TURN_ROUND_DEGREES = 120;
/** Someone who has gone this far on the way back has given up the route that they were on. */
const COMMITTED_METERS = 30;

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

interface FollowedLine {
  walk: Walk;
  turns: Turn[];
  progress: Progress;
  /** Where it ends, as in "Keep going to Alpine". */
  destination: string;
  /** Whether it starts off the way they came from. */
  startsBack: boolean;
}

export type Line = FollowedLine &
  (
    | { kind: 'route'; choice: RouteChoice }
    | {
        kind: 'back';
        to: Destination;
        ways: Ways;
        isGentle: boolean;
        /** Where else it could go, as of when it was drawn. */
        options: Option[];
        /** The route that they were following before. */
        replaced: Line | null;
      }
  );

export interface GuideState {
  /** The route whose details are open. */
  viewed: RouteChoice | null;
  /** The route that is only drawn on the map, to look at. */
  shown: RouteChoice | null;
  /** The route or the way back that they are following. */
  line: Line | null;
  position: LatLng | null;
}

interface SavedRoute {
  id: string;
  isReversed: boolean;
  distance: number;
}

interface Dependencies {
  isRecording: () => boolean;
  /** Where the recording in progress started. */
  getRecordingStart: () => LatLng | null;
  track: typeof trackEvent;
  /** Keeps the route that goes with a recording, in case the app is closed during the hike. */
  storage: { get: () => string | null; set: (value: string | null) => void };
}

export const getChosenWalk = ({ route, isReversed }: RouteChoice): Walk =>
  buildWalk(isReversed ? reverseSteps(route.steps) : route.steps);

/**
 * Knows which route or way back someone is following, and how far along it they are. Like Recorder,
 * it is outside React, so that it keeps up while the phone is locked.
 */
export class RouteGuide {
  private state: GuideState = { viewed: null, shown: null, line: null, position: null };
  private movement: Movement = STANDING_STILL;
  private savedDistance = 0;
  private readonly subscribers = new Set<() => void>();

  constructor(private readonly deps: Dependencies) {}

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

  followRoute(choice: RouteChoice, distance = 0) {
    const walk = getChosenWalk(choice);
    this.setLine(
      {
        kind: 'route',
        choice,
        walk,
        turns: getTurns(walk),
        progress: { ...START, distance, movement: this.movement },
        destination: getPlace(choice.route.placeId).name,
        startsBack: false,
      },
      { viewed: null, shown: null }
    );
  }

  /** Picks up the route that went with a recording, after the app was closed. */
  resumeRoute() {
    if (this.state.line) return;
    const saved = this.deps.storage.get();
    if (!saved) return;
    const { id, isReversed, distance } = JSON.parse(saved) as SavedRoute;
    const route = getSuggestedRoute(id);
    if (route) this.followRoute({ route, isReversed }, distance);
  }

  /** Where on the trails they are, or null if they aren't on them. */
  getSpot(): Spot | null {
    const { position } = this.state;
    return position && findSpot(position, NEAR_TRAIL_METERS);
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
    });
    return 'shown';
  }

  private drawWayBack(spot: Spot, to: Destination, isGentle: boolean): boolean {
    const ways = findWays(spot, to.spot);
    const walk = (isGentle && ways.gentler) || ways.quickest;
    if (walk.length < THERE_METERS) return false;
    const { line } = this.state;
    const { bearing } = this.movement;
    this.setLine({
      kind: 'back',
      to,
      ways,
      isGentle: walk === ways.gentler,
      options: this.getOptions(spot),
      walk,
      turns: getTurns(walk),
      progress: { ...START, movement: this.movement },
      destination: to.name,
      startsBack:
        bearing !== null &&
        Math.abs(wrapAngle(getBearingAt(walk, 0) - bearing)) > TURN_ROUND_DEGREES,
      replaced: line?.kind === 'back' ? line.replaced : line,
    });
    return true;
  }

  /** Takes the line off the map. If they only looked at the way back, their route comes back. */
  stopFollowing() {
    const { line } = this.state;
    if (!line) return;
    this.trackStop();
    const isUnused = line.kind === 'back' && line.progress.distance < COMMITTED_METERS;
    this.setLine(isUnused ? line.replaced : null);
  }

  private trackStop() {
    const { line } = this.state;
    if (!line) return;
    this.deps.track('following_stopped', {
      kind: line.kind,
      percent_done: Math.round((line.progress.distance / line.walk.length) * 100),
    });
  }

  /** The recording is saved or deleted, so the hike is over. */
  endHike() {
    this.setLine(null);
  }

  handlePosition(position: LatLng) {
    const { line } = this.state;
    this.movement = move(this.movement, position);
    if (!line) {
      this.setState({ position });
      return;
    }
    const progress = advance(line.walk, line.progress, position);
    if (line.kind === 'back' && progress.isOffLine && !hasArrived(line)) {
      // They went another way, so show them the way back from there.
      const spot = findSpot(position, NEAR_TRAIL_METERS);
      this.setState({ position });
      if (spot && this.drawWayBack(spot, line.to, line.isGentle)) return;
    }
    this.setState({ position, line: { ...line, progress } });
    if (line.kind === 'route' && Math.abs(progress.distance - this.savedDistance) > 50) this.save();
  }

  private setLine(line: Line | null, change: Partial<GuideState> = {}) {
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
          }
        : null;
    this.deps.storage.set(saved && JSON.stringify(saved));
  }
}

/** GPS rarely gets to the very end. */
const ARRIVED_METERS = 25;

export const getMetersLeft = ({ walk, progress }: Line) => walk.length - progress.distance;
export const hasArrived = (line: Line) => getMetersLeft(line) < ARRIVED_METERS;
