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

/** A trail's length, in whole metres when it is under a kilometre. */
export function formatLength(meters: number): { value: string; unit: 'm' | 'km' } {
  return meters < 1000
    ? { value: Math.round(meters).toString(), unit: 'm' }
    : { value: (meters / 1000).toFixed(1), unit: 'km' };
}

/** For example "9:30 AM". */
export function formatClockTime(timestamp: number): string {
  return new Date(timestamp).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
}

/** For example "Monday, Jan 5 at 9:30 AM", or "Jan 5, 2025 at 9:30 AM" in another year. */
export function formatRecordingDate(timestamp: number, now = Date.now()): string {
  const date = new Date(timestamp);
  const isThisYear = date.getFullYear() === new Date(now).getFullYear();
  const day = date.toLocaleDateString('en-US', {
    weekday: isThisYear ? 'long' : undefined,
    month: 'short',
    day: 'numeric',
    year: isThisYear ? undefined : 'numeric',
  });
  return `${day} at ${formatClockTime(timestamp)}`;
}
