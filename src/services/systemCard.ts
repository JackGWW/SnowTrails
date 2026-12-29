/**
 * Shows the hike in the notification that Android requires while recording, which is a Live Update
 * from Android 16 on. See modules/recording-notification. iOS uses systemCard.ios.ts instead.
 */
import { requireNativeModule } from 'expo';
import { colors } from '../theme';
import { LOCATION_TASK_NAME } from './LocationTracker';
import type { HikeCard, SystemCard } from './RecordingCard';

const RecordingNotification = requireNativeModule<{
  show(card: HikeCard & { color: string }, taskName: string): Promise<void>;
  hide(taskName: string): Promise<void>;
}>('RecordingNotification');

export const systemCard: SystemCard = {
  show: (card) => RecordingNotification.show({ ...card, color: colors.blue }, LOCATION_TASK_NAME),
  hide: () => RecordingNotification.hide(LOCATION_TASK_NAME),
};
