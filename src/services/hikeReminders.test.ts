import * as Notifications from 'expo-notifications';
import {
  allowReminders,
  cancelReminders,
  clearOffRoute,
  haveBecomeAllowed,
  notifyOffRoute,
  remindAfterDriving,
  remindIfStill,
  shouldAskAboutReminders,
  subscribeToReminderTaps,
} from './hikeReminders';
import { reportError } from './telemetry';

jest.mock('@react-native-async-storage/async-storage', () =>
  jest.requireActual('@react-native-async-storage/async-storage/jest/async-storage-mock')
);
jest.mock('./telemetry', () => ({ reportError: jest.fn(), track: jest.fn() }));
jest.mock('expo-notifications', () => ({
  AndroidImportance: { HIGH: 6 },
  SchedulableTriggerInputTypes: { DATE: 'date' },
  scheduleNotificationAsync: jest.fn(async () => ''),
  cancelScheduledNotificationAsync: jest.fn(async () => {}),
  dismissNotificationAsync: jest.fn(async () => {}),
  getPermissionsAsync: jest.fn(async () => ({ granted: true, canAskAgain: true })),
  requestPermissionsAsync: jest.fn(async () => ({ granted: true })),
  getLastNotificationResponse: jest.fn(),
  clearLastNotificationResponse: jest.fn(),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: () => {} })),
}));

const NOW = Date.UTC(2026, 0, 10, 15);
const MINUTE = 60_000;
const schedule = jest.mocked(Notifications.scheduleNotificationAsync);
const scheduledIds = () => schedule.mock.calls.map(([request]) => request.identifier);

beforeEach(async () => {
  await cancelReminders();
  jest.clearAllMocks();
});

test('puts reminders off while they keep moving, but not at every step', async () => {
  await remindIfStill(NOW, NOW);
  expect(schedule).toHaveBeenCalledTimes(3);
  expect(schedule.mock.calls[0]![0].trigger).toMatchObject({ date: NOW + 35 * MINUTE });

  await remindIfStill(NOW + MINUTE, NOW + MINUTE);
  expect(schedule).toHaveBeenCalledTimes(3);

  await remindIfStill(NOW + 6 * MINUTE, NOW + 6 * MINUTE);
  expect(schedule).toHaveBeenCalledTimes(6);
  // The same ids, so that these take the place of the first three.
  expect(new Set(scheduledIds()).size).toBe(3);
});

test('does not bring back reminders whose time has passed', async () => {
  await remindIfStill(NOW, NOW + 60 * MINUTE);
  expect(schedule).toHaveBeenCalledTimes(2);
});

test('cancelling also gets the ones that are still being scheduled', async () => {
  const calls: string[] = [];
  schedule.mockImplementation(async ({ identifier }) => {
    await new Promise(setImmediate);
    calls.push(`schedule ${identifier}`);
    return '';
  });
  jest.mocked(Notifications.cancelScheduledNotificationAsync).mockImplementation(async (id) => {
    calls.push(`cancel ${id}`);
  });
  void remindIfStill(NOW, NOW);
  void remindAfterDriving();
  await cancelReminders();
  const ids = new Set(scheduledIds());
  expect(ids.size).toBe(4);
  for (const id of ids) {
    expect(calls.lastIndexOf(`cancel ${id}`)).toBeGreaterThan(calls.lastIndexOf(`schedule ${id}`));
  }
});

test('a reminder that fails is reported, and does not stop the next', async () => {
  schedule.mockRejectedValueOnce(new Error('no'));
  await remindAfterDriving();
  await remindAfterDriving();
  expect(reportError).toHaveBeenCalledTimes(1);
  expect(schedule).toHaveBeenCalledTimes(2);
});

test('tells them that they left their route, unless they turned notifications off', async () => {
  await notifyOffRoute();
  expect(scheduledIds()).toEqual(['off-route']);
  await clearOffRoute();
  expect(Notifications.dismissNotificationAsync).toHaveBeenCalledWith('off-route');

  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValueOnce({
    granted: false,
  } as Notifications.NotificationPermissionsStatus);
  await notifyOffRoute();
  expect(schedule).toHaveBeenCalledTimes(1);
});

test('waits for permission, and then catches up', async () => {
  const refuse = { granted: false, canAskAgain: true } as Notifications.NotificationPermissionsStatus;
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValueOnce(refuse);
  await remindIfStill(Date.now());
  expect(schedule).not.toHaveBeenCalled();
  await allowReminders();
  expect(schedule).toHaveBeenCalledTimes(3);
  expect(reportError).not.toHaveBeenCalled();
});

test('asks about reminders once', async () => {
  const answer = (granted: boolean, canAskAgain: boolean) =>
    jest
      .mocked(Notifications.getPermissionsAsync)
      .mockResolvedValueOnce({ granted, canAskAgain } as Notifications.NotificationPermissionsStatus);
  answer(true, true);
  expect(await shouldAskAboutReminders()).toBe(false);
  answer(false, false);
  expect(await shouldAskAboutReminders()).toBe(false);
  answer(false, true);
  expect(await shouldAskAboutReminders()).toBe(true);
  answer(false, true);
  expect(await shouldAskAboutReminders()).toBe(false);
});

test('notices the reminder that opened the app', () => {
  const respond = (data: object) =>
    jest.mocked(Notifications.getLastNotificationResponse).mockReturnValueOnce({
      notification: { request: { content: { data } } },
    } as unknown as Notifications.NotificationResponse);
  const onTap = jest.fn();
  respond({});
  subscribeToReminderTaps(onTap);
  expect(onTap).not.toHaveBeenCalled();
  respond({ reason: 'still' });
  subscribeToReminderTaps(onTap);
  expect(onTap).toHaveBeenCalledTimes(1);
  respond({ reason: 'off-route' });
  subscribeToReminderTaps(onTap);
  expect(onTap).toHaveBeenCalledTimes(2);
});

test('notices once that they have become allowed', async () => {
  const refuse = { granted: false, canAskAgain: true } as Notifications.NotificationPermissionsStatus;
  jest.mocked(Notifications.getPermissionsAsync).mockResolvedValueOnce(refuse);
  await haveBecomeAllowed();
  expect(await haveBecomeAllowed()).toBe(true);
  expect(await haveBecomeAllowed()).toBe(false);
});
