import type { LatLng, LocationSample } from '../types';
import { distanceBetween } from '../utils/geo';

const MINUTE = 60 * 1000;

/**
 * Tuned with `node evals/tracking/forgotten.mjs`. Hardly anyone rests for longer than this and
 * then hikes on.
 */
export const STILL_MS = 30 * MINUTE;

const CONFIG = {
  /** Worse fixes than this say too little about where the phone is. */
  maxAccuracyMeters: 50,
  /** Moving less than this, plus the fix's accuracy, is staying in one place. */
  stayRadiusMeters: 60,
  /** Coming back this soon counts as never having left. Stray fixes are common indoors. */
  maxStrayMs: MINUTE,
  /** The same, once they have stayed for a while. It covers going to the car and back. */
  maxAwayMs: 5 * MINUTE,
  minStayMs: 3 * MINUTE,
  /** Nobody keeps this up on snowshoes, even downhill. */
  drivingSpeedMs: 5,
  speedWindowMs: 45 * 1000,
  /** Long enough not to be a single stray fix. */
  minRideMs: 15 * 1000,
  /** Includes the window. */
  minDrivingMs: 65 * 1000,
  /** Faster than any car, so the GPS jumped. */
  maxSpeedMs: 50,
  /** Closer to a trail than this, it could be someone skiing or on a sled. */
  offTrailMeters: 200,
  /** People reach the car, and load it, before they drive off. */
  loadingCarMs: 3 * MINUTE,
  /** They are hiking once they have walked this far, in a straight line, and are on a trail. */
  hikingMeters: 300,
  /** For this long, because a drive or a stray fix can also get them there. */
  minHikingMs: MINUTE,
  onTrailMeters: 40,
  /** Not everyone keeps to our trails, but it is also this far to some cars. */
  hikingOffTrailMeters: 500,
};

const MAX_STAYS = 100;

export interface HikeEnd {
  /** When the hiking stopped, as Unix time in milliseconds. */
  time: number;
  reason: 'still' | 'drove';
}

interface Stay {
  /** Where they came in at first, then the middle of where they have been. */
  place: LatLng;
  sampleCount: number;
  start: number;
  end: number;
}

/**
 * Works out whether someone has finished their hike and forgotten the recording: they have stayed
 * in one place for a long time, or driven away. Once it thinks so, only hiking on changes that. It
 * uses nothing from React or Expo, so that it can be tested on real recordings.
 */
export class HikeWatch {
  /** Places in the order they were visited. While walking, a new one starts about every minute. */
  private stays: Stay[] = [];
  /** Covers the last `speedWindowMs`. */
  private recent: LocationSample[] = [];
  private fastSince: number | null = null;
  /** Where they last rested or were driven to. They hike on from there. */
  private walkingFrom: LatLng | null = null;
  /** Since when they have been far enough from there to be hiking. */
  private farSince: number | null = null;
  /** When the last long rest began, until they hike on from it. */
  private restedAt: number | null = null;
  /** When they first went too fast for hiking, until they hike on. It could still be a sled. */
  private rodeAt: number | null = null;
  private hasDriven = false;
  /** They said they weren't finished, so the rest of this drive is not news. */
  private ignoresDriving = false;
  private readonly distanceToTrail: (point: LatLng) => number;
  /** Nothing can end before it has begun. Some people start recording at home or in the lodge. */
  private hasBegun: boolean;

  /** `distanceToTrail` is in metres. Pass `hasHiked` when they already have, before this. */
  constructor(distanceToTrail: (point: LatLng) => number, hasHiked = false) {
    this.distanceToTrail = distanceToTrail;
    this.hasBegun = hasHiked;
  }

  get hasHiked(): boolean {
    return this.hasBegun;
  }

  /**
   * When they arrived where they are now, or null before the first location. A place they only just
   * left still counts, because they may be back at the next fix.
   */
  get arrivedAt(): number | null {
    const now = this.recent.at(-1)?.timestamp ?? 0;
    return this.stays.find((stay) => canReturnTo(stay, now))?.start ?? null;
  }

  add(sample: LocationSample) {
    if ((sample.accuracy ?? 0) > CONFIG.maxAccuracyMeters) return;
    if (sample.timestamp <= (this.recent.at(-1)?.timestamp ?? -Infinity)) return;
    this.walkingFrom ??= sample;
    this.updateStay(sample);
    this.updateSpeed(sample);
    this.updateHiking(sample);
  }

  /** When the hike ended, if they have driven off since. Unlike resting, that doesn't take a clock. */
  get droveAt(): number | null {
    const end = this.getEnd(0);
    return end?.reason === 'drove' ? end.time : null;
  }

  /** Carries on from a drive that was noticed before the app was closed. */
  resumeDrive(endedAt: number) {
    this.hasBegun = this.hasDriven = true;
    this.rodeAt = endedAt;
    this.restedAt = null;
    // The drive has moved them since the last recorded point.
    this.walkingFrom = this.farSince = null;
  }

  /** Takes the time, because Android phones report nothing while they lie still. */
  getEnd(now: number): HikeEnd | null {
    if (!this.hasHiked) return null;
    if (this.hasDriven) {
      return { time: Math.min(this.restedAt ?? Infinity, this.rodeAt ?? Infinity), reason: 'drove' };
    }
    if (this.restedAt !== null) return { time: this.restedAt, reason: 'still' };
    const stay = this.stays.at(-1);
    if (!stay || now - stay.start < STILL_MS) return null;
    return { time: stay.start, reason: 'still' };
  }

  /**
   * They are still hiking. Only what happens from now on can end the hike, and not the rest of a
   * drive that they are on. That can be unknown when going through a saved route again, because it
   * lacks many of the fixes from a drive.
   */
  dismiss(now: number, isDriving = this.hasDriven) {
    this.ignoresDriving ||= isDriving;
    this.hasDriven = false;
    this.restedAt = this.rodeAt = null;
    const stay = this.stays.at(-1);
    if (stay) this.stays = [{ ...stay, start: now, end: now }];
  }

  private updateStay(sample: LocationSample) {
    const { timestamp } = sample;
    const isAt = ({ place }: Stay) =>
      distanceBetween(place, sample) <= CONFIG.stayRadiusMeters + (sample.accuracy ?? 0);
    const last = this.stays.at(-1);
    if (last) last.end = timestamp;

    const index = this.stays.findIndex(
      (stay) => (stay === last || canReturnTo(stay, timestamp)) && isAt(stay)
    );
    if (index >= 0) {
      this.stays.length = index + 1;
      settle(this.stays[index]!, sample);
    } else {
      this.stays.push({ place: sample, sampleCount: 1, start: timestamp, end: timestamp });
      if (this.stays.length > MAX_STAYS) this.stays.shift();
    }

    const stay = index >= 0 ? this.stays[index]! : last;
    if (stay && stay.end - stay.start >= STILL_MS && this.restedAt === null) {
      this.restedAt = stay.start;
      this.walkingFrom = stay.place;
    }
  }

  private updateSpeed(sample: LocationSample) {
    const { timestamp } = sample;
    const previous = this.recent.at(-1);
    if (previous && getSpeed(previous, sample) > CONFIG.maxSpeedMs) {
      this.recent = [];
      this.fastSince = null;
    }
    const { recent } = this;
    recent.push(sample);
    while (recent.length > 2 && timestamp - recent[1]!.timestamp >= CONFIG.speedWindowMs) {
      recent.shift();
    }
    // Even for a moment, so that the start of a drive isn't taken for a walk.
    const isRiding = recent.some(
      (from) =>
        timestamp - from.timestamp >= CONFIG.minRideMs &&
        getSpeed(from, sample) >= CONFIG.drivingSpeedMs
    );
    if (isRiding) {
      this.walkingFrom = sample;
      this.farSince = null;
    }

    const from = recent[0]!;
    if (timestamp - from.timestamp < CONFIG.speedWindowMs) return;
    if (getSpeed(from, sample) < CONFIG.drivingSpeedMs) {
      this.fastSince = null;
      return;
    }
    this.fastSince ??= from.timestamp;
    if (timestamp - this.fastSince < CONFIG.minDrivingMs) return;
    if (this.ignoresDriving) return;
    this.rodeAt ??= this.findArrivalAtCar(this.fastSince);
    this.hasDriven ||= this.distanceToTrail(sample) >= CONFIG.offTrailMeters;
  }

  /** Measured in a straight line, because GPS that wanders also adds up to a long way. */
  private updateHiking(sample: LocationSample) {
    const isWaiting =
      !this.hasHiked || this.restedAt !== null || this.rodeAt !== null || this.ignoresDriving;
    if (!isWaiting) return;
    const walked = distanceBetween(this.walkingFrom!, sample) - (sample.accuracy ?? 0);
    const isFar =
      walked >= CONFIG.hikingMeters &&
      ((walked >= CONFIG.hikingOffTrailMeters && !this.hasDriven) ||
        this.distanceToTrail(sample) <= CONFIG.onTrailMeters);
    if (!isFar) {
      this.farSince = null;
      return;
    }
    this.farSince ??= sample.timestamp;
    if (sample.timestamp - this.farSince < CONFIG.minHikingMs) return;
    this.farSince = null;
    this.hasBegun = true;
    this.hasDriven = this.ignoresDriving = false;
    this.restedAt = this.rodeAt = null;
  }

  /** If they spent a while at the car, the hike ended on reaching it, and not when it drove off. */
  private findArrivalAtCar(droveOffAt: number): number {
    const before = this.stays.filter(
      ({ start, end }) => start <= droveOffAt && end >= droveOffAt - CONFIG.loadingCarMs
    );
    const longest = before.reduce<Stay | null>(
      (best, stay) => (best && best.end - best.start >= stay.end - stay.start ? best : stay),
      null
    );
    const isLong = longest !== null && longest.end - longest.start >= CONFIG.loadingCarMs;
    return isLong ? longest.start : droveOffAt;
  }
}

function canReturnTo({ start, end }: Stay, now: number): boolean {
  return now - end <= (end - start >= CONFIG.minStayMs ? CONFIG.maxAwayMs : CONFIG.maxStrayMs);
}

/** Only averages once they have stopped, because otherwise it would follow a slow walker. */
function settle(stay: Stay, sample: LocationSample) {
  stay.end = sample.timestamp;
  if (stay.end - stay.start < CONFIG.minStayMs) return;
  stay.sampleCount++;
  const { place, sampleCount } = stay;
  stay.place = {
    latitude: place.latitude + (sample.latitude - place.latitude) / sampleCount,
    longitude: place.longitude + (sample.longitude - place.longitude) / sampleCount,
  };
}

function getSpeed(from: LocationSample, to: LocationSample): number {
  return distanceBetween(from, to) / ((to.timestamp - from.timestamp) / 1000);
}
