/**
 * Generate an auto-suggested name for a recording based on the timestamp
 * Format: "{TimeOfDay} Snowshoe"
 * Examples:
 *   - "Morning Snowshoe"
 *   - "Afternoon Snowshoe"
 *   - "Evening Snowshoe"
 *   - "Night Snowshoe"
 *
 * @param {number} timestamp - Unix timestamp in milliseconds
 * @returns {string} Auto-generated recording name
 */
export function generateRecordingName(timestamp) {
  const date = new Date(timestamp);
  const hour = date.getHours();

  // Determine time of day based on hour
  let timeOfDay;
  if (hour >= 5 && hour < 12) {
    timeOfDay = 'Morning';
  } else if (hour >= 12 && hour < 17) {
    timeOfDay = 'Afternoon';
  } else if (hour >= 17 && hour < 24) {
    timeOfDay = 'Evening';
  } else {
    timeOfDay = 'Night';
  }

  return `${timeOfDay} Snowshoe`;
}
