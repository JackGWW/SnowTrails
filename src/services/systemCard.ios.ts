/** Shows the hike as a Live Activity, on the lock screen and in the Dynamic Island. */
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

/** Once per recording, or someone who has swiped the card away would get it back. */
let canStart = true;

export const systemCard: SystemCard = {
  async show(card: HikeCard) {
    const props = {
      ...card,
      colors: {
        background: colors.ink,
        text: colors.white,
        label: colors.outline,
        recording: colors.redOnDark,
      },
    };
    const staleDate = card.isRecording ? new Date(Date.now() + STALE_MS) : undefined;
    const [current] = HikeActivity.getInstances();
    if (current) {
      canStart = false;
      await current.update(props, staleDate);
      return;
    }
    // iOS only lets an app that is on screen start one.
    if (!canStart || AppState.currentState === 'background') return;
    canStart = false;
    try {
      HikeActivity.start(props, undefined, staleDate);
    } catch (error) {
      // Live Activities can be turned off in the phone's settings.
      log('info', `Live Activity not started: ${String(error)}`);
    }
  },

  async hide() {
    canStart = true;
    await Promise.all(HikeActivity.getInstances().map((activity) => activity.end('immediate')));
  },
};
