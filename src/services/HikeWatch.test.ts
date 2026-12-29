import { sampleAt, START_TIME } from '../test/fixtures';
import { HikeWatch, type HikeEnd } from './HikeWatch';

const MINUTE = 60_000;

function createHiker() {
  const watch: HikeWatch = new HikeWatch(() => hiker.metersToTrail);
  const hiker = {
    meters: 0,
    now: START_TIME,
    metersToTrail: 0,
    /** Moves north, with a fix every 5 seconds. */
    move(minutes: number, speed: number) {
      for (let i = 0; i < minutes * 12; i++) {
        hiker.now += 5000;
        hiker.meters += speed * 5;
        watch.add(sampleAt(hiker.meters, hiker.now));
      }
    },
    /** Sits still while every fix is off by up to this much, with a stray one every minute. */
    sitIndoors(minutes: number, wanderMeters: number) {
      for (let i = 1; i <= minutes * 12; i++) {
        hiker.now += 5000;
        const offset = i % 12 === 0 ? 200 : wanderMeters * Math.sin(i);
        watch.add({ ...sampleAt(hiker.meters + offset, hiker.now), accuracy: 20 });
      }
    },
    getEnd: (): HikeEnd | null => watch.getEnd(hiker.now),
    watch,
  };
  return hiker;
}

test('lunch is not the end of the hike', () => {
  const hiker = createHiker();
  hiker.move(20, 1);
  hiker.now += 25 * MINUTE;
  expect(hiker.getEnd()).toBeNull();
  hiker.now += 10 * MINUTE;
  expect(hiker.getEnd()?.reason).toBe('still');
  hiker.move(7, 1);
  expect(hiker.getEnd()).toBeNull();
});

test('GPS that wanders indoors is lying still', () => {
  const hiker = createHiker();
  hiker.move(20, 1);
  const inside = hiker.now;
  hiker.sitIndoors(31, 60);
  expect(hiker.getEnd()?.reason).toBe('still');
  expect(Math.abs(hiker.getEnd()!.time - inside)).toBeLessThan(2 * MINUTE);
});

test('going to the car and back does not change when the hike ended', () => {
  const hiker = createHiker();
  hiker.move(20, 1);
  const inside = hiker.now;
  hiker.sitIndoors(20, 20);
  hiker.move(2, 1);
  hiker.move(2, -1);
  hiker.sitIndoors(10, 20);
  expect(Math.abs(hiker.getEnd()!.time - inside)).toBeLessThan(2 * MINUTE);
  // Leaving after that doesn't either.
  hiker.move(3, 1);
  expect(Math.abs(hiker.getEnd()!.time - inside)).toBeLessThan(2 * MINUTE);
});

test('a hike that has not begun cannot be over', () => {
  const hiker = createHiker();
  hiker.sitIndoors(45, 20);
  expect(hiker.getEnd()).toBeNull();
  hiker.metersToTrail = 1000;
  hiker.move(10, 14);
  expect(hiker.getEnd()).toBeNull();
});

test('driving off ends the hike when they reached the car', () => {
  const hiker = createHiker();
  hiker.move(20, 1);
  const atCar = hiker.now;
  hiker.now += 8 * MINUTE;
  hiker.metersToTrail = 1000;
  hiker.move(3, 14);
  expect(hiker.getEnd()?.reason).toBe('drove');
  expect(Math.abs(hiker.getEnd()!.time - atCar)).toBeLessThan(1.5 * MINUTE);
});

test('a long rest before driving off is not part of the hike', () => {
  const hiker = createHiker();
  hiker.move(20, 1);
  const inside = hiker.now;
  hiker.now += 60 * MINUTE;
  hiker.metersToTrail = 500;
  hiker.move(8, 1);
  hiker.move(3, 14);
  expect(Math.abs(hiker.getEnd()!.time - inside)).toBeLessThan(1.5 * MINUTE);
});

test('sledding or skiing down a trail is not driving', () => {
  const hiker = createHiker();
  hiker.move(20, 1);
  hiker.move(4, 9);
  expect(hiker.getEnd()).toBeNull();
});

test('driving to another trail and hiking on is not the end', () => {
  const hiker = createHiker();
  hiker.move(20, 1);
  hiker.metersToTrail = 1000;
  hiker.move(5, 14);
  hiker.metersToTrail = 0;
  hiker.move(2, 1);
  expect(hiker.getEnd()?.reason).toBe('drove');
  hiker.move(6, 1);
  expect(hiker.getEnd()).toBeNull();
});

test('a few bad fixes are not driving', () => {
  const hiker = createHiker();
  hiker.metersToTrail = 1000;
  hiker.move(10, 1);
  for (let i = 0; i < 4; i++) {
    hiker.now += 5000;
    hiker.watch.add(sampleAt(hiker.meters + 700, hiker.now));
  }
  hiker.move(5, 1);
  expect(hiker.getEnd()).toBeNull();
});

test('GPS that jumps away for a minute is not driving', () => {
  const hiker = createHiker();
  hiker.move(20, 1);
  hiker.metersToTrail = 1000;
  hiker.meters += 700;
  hiker.move(1.5, 0);
  hiker.meters -= 700;
  hiker.move(5, 1);
  expect(hiker.getEnd()).toBeNull();
});

test('without a stop at the car, the hike ends when they drive off', () => {
  const hiker = createHiker();
  hiker.move(20, 1);
  const droveOff = hiker.now;
  hiker.metersToTrail = 1000;
  hiker.move(3, 20);
  expect(Math.abs(hiker.getEnd()!.time - droveOff)).toBeLessThan(45_000);
});

test('after they say they are still hiking, only a new rest or drive counts', () => {
  const hiker = createHiker();
  hiker.move(20, 1);
  hiker.now += 40 * MINUTE;
  hiker.watch.dismiss(hiker.now);
  hiker.now += 20 * MINUTE;
  expect(hiker.getEnd()).toBeNull();
  hiker.now += 15 * MINUTE;
  expect(hiker.getEnd()?.reason).toBe('still');

  hiker.metersToTrail = 1000;
  hiker.move(3, 14);
  expect(hiker.getEnd()?.reason).toBe('drove');
  hiker.watch.dismiss(hiker.now);
  hiker.move(5, 14);
  expect(hiker.getEnd()).toBeNull();

  hiker.metersToTrail = 0;
  hiker.move(10, 1);
  hiker.metersToTrail = 1000;
  hiker.move(3, 14);
  expect(hiker.getEnd()?.reason).toBe('drove');
});
