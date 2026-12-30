import type { LocationSample } from '../types';
import { distanceBetween } from '../utils/geo';

const MINUTE = 60 * 1000;

/** Tuned with `node evals/tracking/off_route.mjs`. It is better late than wrong. */
const CONFIG = {
  /** Worse fixes than this say too little about where the phone is. */
  maxAccuracyMeters: 40,
  /** When the phone doesn't say. */
  usualAccuracyMeters: 15,
  /** Being this far from the route, plus the fix's accuracy, is being off it. */
  offMeters: 50,
  /** GPS among trees and the drawn trail are each off by some metres. */
  onMeters: 40,
  /** They have to be off it at every fix for this long. */
  minAwayMs: 2 * MINUTE,
  /** And have gone this far meanwhile, in a straight line, because GPS that wanders also adds up. */
  minAwayMeters: 60,
  minFixes: 5,
  /** After hearing nothing for this long, it takes new evidence. */
  maxGapMs: 2 * MINUTE,
  /** Someone who is this much nearer again has noticed by themselves. */
  returningMeters: 20,
  /** Nobody keeps this up on snowshoes, so they are driving home. */
  drivingSpeedMs: 4,
  /** After being back on the route for this long, leaving it again is news. */
  minBackMs: 3 * MINUTE,
};

type Fix = Pick<LocationSample, 'latitude' | 'longitude' | 'timestamp' | 'accuracy'>;

/**
 * Works out whether someone who follows a route has left it. It uses nothing from React or Expo, so
 * that it can be tested on real recordings.
 */
export class OffRouteWatch {
  /** Their first fix off the route, until they are nearer again. */
  private leftAt: Fix | null = null;
  private lastFix: Fix | null = null;
  private fixCount = 0;
  private farthest = 0;
  /** Nobody can leave a route before they were on it. After a restart, that has to be seen again. */
  private hasBeenOn = false;
  /** Stays true until they have been back on the route for a while. */
  private hasTold = false;
  private backSince: number | null = null;

  /** Takes how far the nearest part of the route is, in metres. Says when that is news. */
  add(fix: Fix, offset: number): 'left' | 'back' | null {
    const accuracy = fix.accuracy ?? CONFIG.usualAccuracyMeters;
    if (accuracy > CONFIG.maxAccuracyMeters) return null;
    if (this.lastFix && fix.timestamp <= this.lastFix.timestamp) return null;
    const isLate =
      this.lastFix !== null && fix.timestamp - this.lastFix.timestamp > CONFIG.maxGapMs;
    this.lastFix = fix;

    if (offset < CONFIG.offMeters + accuracy) {
      this.leftAt = null;
      return offset <= CONFIG.onMeters ? this.comeBack(fix) : null;
    }
    this.backSince = null;
    if (!this.leftAt || isLate) {
      this.leftAt = fix;
      this.fixCount = 0;
      this.farthest = 0;
    }
    this.fixCount++;
    this.farthest = Math.max(this.farthest, offset);
    if (!this.hasBeenOn || this.hasTold || !this.hasLeft(this.leftAt, fix, offset)) return null;
    this.hasTold = true;
    return 'left';
  }

  private hasLeft(from: Fix, fix: Fix, offset: number): boolean {
    const time = fix.timestamp - from.timestamp;
    const distance = distanceBetween(from, fix);
    return (
      time >= CONFIG.minAwayMs &&
      this.fixCount >= CONFIG.minFixes &&
      distance >= CONFIG.minAwayMeters &&
      distance / (time / 1000) < CONFIG.drivingSpeedMs &&
      offset > this.farthest - CONFIG.returningMeters
    );
  }

  private comeBack({ timestamp }: Fix): 'back' | null {
    const isFirst = !this.hasBeenOn;
    this.hasBeenOn = true;
    // They may have been told before the app was closed.
    if (!this.hasTold) return isFirst ? 'back' : null;
    const isNews = this.backSince === null;
    this.backSince ??= timestamp;
    if (timestamp - this.backSince >= CONFIG.minBackMs) this.hasTold = false;
    return isNews ? 'back' : null;
  }
}
