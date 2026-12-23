import type { RecordingStats } from '../../types';
import { formatDistance, formatElevation, formatTime } from '../../utils/formatters';
import type { Stat } from '../ui/StatsRow';

/** The figures shown for every recording, in the order they are always shown. */
export const toStats = ({ distance, elapsedTime, elevationGain }: RecordingStats): Stat[] => [
  { label: 'Distance', value: formatDistance(distance), unit: 'km' },
  { label: 'Time', value: formatTime(elapsedTime) },
  { label: 'Climb', value: formatElevation(elevationGain), unit: 'm' },
];
