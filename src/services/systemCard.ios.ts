/** Shows the hike as a Live Activity, on the lock screen and in the Dynamic Island. */
import Storage from 'expo-sqlite/kv-store';
import { AppState } from 'react-native';
import HikeActivity from '../components/recordings/HikeActivity';
import { colors } from '../theme';
import type { HikeCard, SystemCard } from './RecordingCard';
import { log } from './telemetry';

/**
 * Without an update for this long, the card says that the recording was interrupted. By then, the
 * recorder doesn't carry on by itself either.
 */
const STALE_MS = 10 * 60 * 1000;
/**
 * iOS ends a card after 8 hours, but can leave it on the lock screen for 4 more, where the app can't
 * change or remove it. So replace it, or at least remove it, before that. That takes an update, so
 * after a long break or a crash, iOS may still leave one behind.
 */
const MAX_AGE_MS = 7.75 * 60 * 60 * 1000;

/**
 * When this recording's card was started. If there is no card any more, they have swiped it away, or
 * iOS has ended it. Don't start another, which they don't want, or which would show up next to it.
 */
const STARTED_AT_KEY = 'live-activity-started-at';

let hasLoggedFailure = false;

export const systemCard: SystemCard = {
  async show(card: HikeCard) {
    const now = Date.now();
    const props = {
      ...card,
      colors: {
        background: colors.splash,
        text: colors.white,
        label: colors.splashSnow,
        recording: colors.redOnDark,
      },
    };
    const staleDate = card.isRecording ? new Date(now + STALE_MS) : undefined;
    const startedAt = Storage.getItemSync(STARTED_AT_KEY);
    const [current] = HikeActivity.getInstances();
    if (current) {
      if (now - Number(startedAt ?? now) < MAX_AGE_MS) {
        await current.update(props, staleDate);
        return;
      }
      await current.end('immediate');
      Storage.removeItemSync(STARTED_AT_KEY);
    } else if (startedAt !== null) {
      return;
    }

    // iOS only lets an app that is on screen start one.
    if (AppState.currentState !== 'active') return;
    try {
      HikeActivity.start(props, undefined, staleDate);
      Storage.setItemSync(STARTED_AT_KEY, String(now));
    } catch (error) {
      // Live Activities can be turned off in the phone's settings, and on again during the hike.
      if (!hasLoggedFailure) log('info', `Live Activity not started: ${String(error)}`);
      hasLoggedFailure = true;
    }
  },

  async hide() {
    Storage.removeItemSync(STARTED_AT_KEY);
    await Promise.all(HikeActivity.getInstances().map((activity) => activity.end('immediate')));
  },
};
