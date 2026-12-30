/**
 * Notifications during a hike: for people who leave the route that they are following, and for
 * those who forget to stop recording. The ones about lying still are handed to the OS ahead of time
 * and put off while the user keeps moving. Android phones report no locations while they lie still,
 * and any phone may have closed the app, so there may be nothing running to send one then.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import { Platform } from 'react-native';
import { colors } from '../theme';
import { STILL_MS } from './HikeWatch';
import { reportError, track } from './telemetry';

const CHANNEL_ID = 'recording-reminders';
const ASKED_KEY = 'reminders_asked';
const DROVE_ID = 'recording-drove';
/** A channel of its own, so that Android users can turn off one without the other. */
const ROUTE_CHANNEL_ID = 'route-guidance';
const OFF_ROUTE_ID = 'off-route';

const MINUTE = 60 * 1000;
/** Putting them off means several native calls, so it isn't done for every step. */
const PUT_OFF_EVERY_MS = 5 * MINUTE;
/** After the last movement. The later ones are for people who missed the first. */
const STILL_REMINDERS = [STILL_MS + PUT_OFF_EVERY_MS, 2 * 60 * MINUTE, 5 * 60 * MINUTE].map(
  (delay, i) => ({ id: `recording-still-${i}`, delay })
);

let scheduledFrom: number | null = null;
let lastTask: Promise<unknown> = Promise.resolve();

/** One at a time, so that cancelling also gets the ones still being scheduled. Never rejects. */
function inOrder(operation: string, task: () => Promise<unknown>): Promise<void> {
  const result = lastTask.then(task).then(
    () => {},
    (error) => reportError(error, { service: 'hikeReminders', operation })
  );
  lastTask = result;
  return result;
}

export const REMINDER_TITLE = 'Finished your hike?';
export const REMINDER_TEXT = 'Your recording is still running.';

/** iOS refuses reminders from an app that isn't allowed to send them. */
const isAllowed = async () => (await Notifications.getPermissionsAsync()).granted;

let wasAllowed: boolean | null = null;

/**
 * Whether they were allowed since the last call, by our question or in the phone's settings. Never
 * rejects.
 */
export async function haveBecomeAllowed(): Promise<boolean> {
  try {
    const before = wasAllowed;
    wasAllowed = await isAllowed();
    return before === false && wasAllowed;
  } catch (error) {
    reportError(error, { service: 'hikeReminders', operation: 'check-permission' });
    return false;
  }
}

const content = (reason: 'still' | 'drove') => ({
  title: REMINDER_TITLE,
  body: REMINDER_TEXT,
  sound: true,
  color: colors.blue,
  data: { reason },
});

/** Reminds them if they are still in the same place long after they arrived there. */
export function remindIfStill(arrivedAt: number, now = Date.now()): Promise<void> {
  if (scheduledFrom !== null && Math.abs(arrivedAt - scheduledFrom) < PUT_OFF_EVERY_MS) {
    return Promise.resolve();
  }
  scheduledFrom = arrivedAt;
  return inOrder('schedule', async () => {
    if (!(await isAllowed())) return;
    for (const { id, delay } of STILL_REMINDERS) {
      const date = arrivedAt + delay;
      if (date <= now) continue;
      await Notifications.scheduleNotificationAsync({
        identifier: id,
        content: content('still'),
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date,
          channelId: CHANNEL_ID,
        },
      });
    }
  });
}

/** Reminds them now, because they have driven away. */
export function remindAfterDriving(): Promise<void> {
  return inOrder('notify', async () => {
    if (!(await isAllowed())) return;
    await Notifications.scheduleNotificationAsync({
      identifier: DROVE_ID,
      content: content('drove'),
      trigger: Platform.OS === 'android' ? { channelId: CHANNEL_ID } : null,
    });
  });
}

/** Not shown while the app is on screen, where the map says it already. */
export function notifyOffRoute(): Promise<void> {
  return inOrder('notify-off-route', async () => {
    if (!(await isAllowed())) return;
    await Notifications.scheduleNotificationAsync({
      identifier: OFF_ROUTE_ID,
      content: {
        title: 'You’ve left your route',
        body: 'Open the map to get back to it.',
        sound: true,
        color: colors.blue,
        data: { reason: 'off-route' },
      },
      trigger: Platform.OS === 'android' ? { channelId: ROUTE_CHANNEL_ID } : null,
    });
  });
}

export function clearOffRoute(): Promise<void> {
  return inOrder('clear-off-route', () => Notifications.dismissNotificationAsync(OFF_ROUTE_ID));
}

/** Takes back every reminder about the recording, whether or not it has been shown. */
export function cancelReminders(): Promise<void> {
  scheduledFrom = null;
  return inOrder('cancel', async () => {
    for (const id of [DROVE_ID, ...STILL_REMINDERS.map((reminder) => reminder.id)]) {
      await Notifications.cancelScheduledNotificationAsync(id);
      await Notifications.dismissNotificationAsync(id);
    }
  });
}

/**
 * Gets ready to send reminders. Returns true if the user should be asked about them first, which
 * is only ever once. Never rejects.
 */
export async function shouldAskAboutReminders(): Promise<boolean> {
  try {
    if (Platform.OS === 'android') {
      // Also has to be there before Android will ask for permission.
      await Notifications.setNotificationChannelAsync(CHANNEL_ID, {
        name: 'Recording reminders',
        importance: AndroidImportance.HIGH,
      });
      await Notifications.setNotificationChannelAsync(ROUTE_CHANNEL_ID, {
        name: 'Leaving your route',
        importance: AndroidImportance.HIGH,
      });
    }
    const { granted, canAskAgain } = await Notifications.getPermissionsAsync();
    if (granted || !canAskAgain) return false;
    if (await AsyncStorage.getItem(ASKED_KEY)) return false;
    await AsyncStorage.setItem(ASKED_KEY, 'true');
    return true;
  } catch (error) {
    reportError(error, { service: 'hikeReminders', operation: 'check-permission' });
    return false;
  }
}

/** Never rejects. */
export async function allowReminders(): Promise<void> {
  try {
    const { granted } = await Notifications.requestPermissionsAsync({
      ios: { allowAlert: true, allowSound: true, allowBadge: false },
    });
    track('reminders_answered', { is_granted: granted });
    // The ones for this recording had to wait for this.
    const from = scheduledFrom;
    scheduledFrom = null;
    if (granted && from !== null) await remindIfStill(from);
  } catch (error) {
    reportError(error, { service: 'hikeReminders', operation: 'ask-permission' });
  }
}

/** Calls back when the user taps a reminder, including the one that opened the app. */
export function subscribeToReminderTaps(onTap: () => void): () => void {
  const handle = ({ notification }: Notifications.NotificationResponse) => {
    const reason = notification.request.content.data?.reason;
    if (reason !== 'still' && reason !== 'drove' && reason !== 'off-route') return;
    Notifications.clearLastNotificationResponse();
    track('reminder_opened', { reason });
    onTap();
  };
  const last = Notifications.getLastNotificationResponse();
  if (last) handle(last);
  const subscription = Notifications.addNotificationResponseReceivedListener(handle);
  return () => subscription.remove();
}
