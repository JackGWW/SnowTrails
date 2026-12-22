/** Suggests a name such as "Morning Snowshoe" from the local time of day. */
export function generateRecordingName(timestamp: number): string {
  const hour = new Date(timestamp).getHours();

  let timeOfDay = 'Night';
  if (hour >= 5 && hour < 12) timeOfDay = 'Morning';
  else if (hour >= 12 && hour < 17) timeOfDay = 'Afternoon';
  else if (hour >= 17) timeOfDay = 'Evening';

  return `${timeOfDay} Snowshoe`;
}
