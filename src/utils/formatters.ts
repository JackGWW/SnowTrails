const pad = (n: number) => n.toString().padStart(2, '0');

function splitDuration(totalSeconds: number) {
  return {
    hours: Math.floor(totalSeconds / 3600),
    minutes: Math.floor((totalSeconds % 3600) / 60),
    seconds: Math.floor(totalSeconds % 60),
  };
}

/** H:MM:SS, or M:SS when under an hour. */
export function formatTime(totalSeconds: number): string {
  const { hours, minutes, seconds } = splitDuration(totalSeconds);
  return hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${minutes}:${pad(seconds)}`;
}

/** Always HH:MM:SS. */
export function formatDuration(totalSeconds: number): string {
  const { hours, minutes, seconds } = splitDuration(totalSeconds);
  return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
}

/** Metres to kilometres with one decimal place, without a unit. */
export function formatDistance(meters: number): string {
  return (meters / 1000).toFixed(1);
}

/** Whole metres, without a unit. */
export function formatElevation(meters: number): string {
  return Math.round(meters).toString();
}

/** For example "Jan 5, 2026, 9:30 AM". */
export function formatRecordingDate(timestamp: number): string {
  return new Date(timestamp).toLocaleString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
  });
}
