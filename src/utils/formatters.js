/**
 * Format time with smart hours display.
 * Shows HH:MM:SS when hours > 0, otherwise MM:SS.
 * @param {number} seconds - Total seconds
 * @returns {string} Formatted time string
 */
export function formatTime(seconds) {
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = Math.floor(seconds % 60);

  if (hrs > 0) {
    return `${hrs}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

/**
 * Calculate bounds from an array of coordinates for camera fitting.
 * @param {Array<{latitude: number, longitude: number}>} coordinates
 * @returns {{northEast: [number, number], southWest: [number, number]} | null}
 */
export function getBoundsFromCoordinates(coordinates) {
  if (!coordinates || coordinates.length === 0) return null;

  let minLat = coordinates[0].latitude;
  let maxLat = coordinates[0].latitude;
  let minLon = coordinates[0].longitude;
  let maxLon = coordinates[0].longitude;

  coordinates.forEach((coord) => {
    minLat = Math.min(minLat, coord.latitude);
    maxLat = Math.max(maxLat, coord.latitude);
    minLon = Math.min(minLon, coord.longitude);
    maxLon = Math.max(maxLon, coord.longitude);
  });

  return {
    northEast: [maxLon, maxLat],
    southWest: [minLon, minLat],
  };
}

/**
 * Get a coordinate key string for mapping lookups.
 * @param {{latitude: number, longitude: number}} coordinate
 * @param {number} latDecimals - Decimal precision for latitude
 * @param {number} longDecimals - Decimal precision for longitude
 * @returns {string}
 */
export function getCoordinateKey(coordinate, latDecimals, longDecimals) {
  return coordinate.latitude.toFixed(latDecimals) + "," + coordinate.longitude.toFixed(longDecimals);
}

