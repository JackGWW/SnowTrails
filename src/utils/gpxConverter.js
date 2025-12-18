import * as Application from 'expo-application';
import * as Device from 'expo-device';
import { formatDistance, formatElevation, formatDuration } from '../services/LocationTracker';

/**
 * Escape XML special characters
 */
function escapeXml(str) {
  if (!str) return '';
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

/**
 * Format timestamp to ISO 8601
 */
function formatTimestamp(timestamp) {
  return new Date(timestamp).toISOString();
}

/**
 * Generate GPX XML from coordinates and metadata
 *
 * @param {Array} coordinates - Array of coordinate objects with lat/lon/altitude/timestamp/etc
 * @param {Object} metadata - Recording metadata
 * @param {number} metadata.distance - Total distance in meters
 * @param {number} metadata.elevationGain - Total elevation gain in meters
 * @param {number} metadata.elapsedTime - Total elapsed time in seconds
 * @param {number} metadata.timestamp - Recording start timestamp
 * @returns {string} GPX XML string
 */
export function generateGPX(coordinates, metadata) {
  const { distance, elevationGain, elapsedTime, timestamp } = metadata;

  // Get app/device info
  const appVersion = Application.nativeApplicationVersion || '2.0.1';
  const platform = Device.osName || 'Unknown';
  const osVersion = Device.osVersion || '';

  // Format metadata description
  const distanceKm = (distance / 1000).toFixed(1);
  const elevationM = Math.round(elevationGain);
  const duration = formatDuration(elapsedTime);
  const description = `Distance: ${distanceKm}km, Elevation: ${elevationM}m, Duration: ${duration}`;

  // Build GPX XML
  let gpx = '<?xml version="1.0" encoding="UTF-8"?>\n';
  gpx += '<gpx version="1.1" creator="SnowTrails" ';
  gpx += 'xmlns="http://www.topografix.com/GPX/1/1" ';
  gpx += 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ';
  gpx += 'xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">\n';

  // Metadata
  gpx += '  <metadata>\n';
  gpx += '    <name>SnowTrails Recording</name>\n';
  gpx += `    <desc>${escapeXml(description)}</desc>\n`;
  gpx += `    <time>${formatTimestamp(timestamp)}</time>\n`;
  gpx += '    <extensions>\n';
  gpx += `      <distance>${distance}</distance>\n`;
  gpx += `      <elevationGain>${elevationGain}</elevationGain>\n`;
  gpx += `      <duration>${elapsedTime}</duration>\n`;
  gpx += `      <device>${escapeXml(platform)} ${escapeXml(osVersion)}</device>\n`;
  gpx += `      <app>SnowTrails ${escapeXml(appVersion)}</app>\n`;
  gpx += '    </extensions>\n';
  gpx += '  </metadata>\n';

  // Track
  gpx += '  <trk>\n';
  gpx += '    <name>SnowTrails Route</name>\n';
  gpx += '    <trkseg>\n';

  // Track points
  coordinates.forEach(coord => {
    const lat = coord.latitude.toFixed(6);
    const lon = coord.longitude.toFixed(6);

    gpx += `      <trkpt lat="${lat}" lon="${lon}">\n`;

    // Elevation (optional)
    if (coord.altitude != null) {
      gpx += `        <ele>${coord.altitude.toFixed(1)}</ele>\n`;
    }

    // Timestamp
    gpx += `        <time>${formatTimestamp(coord.timestamp)}</time>\n`;

    // Extensions for additional data
    gpx += '        <extensions>\n';
    if (coord.accuracy != null) {
      gpx += `          <accuracy>${coord.accuracy.toFixed(1)}</accuracy>\n`;
    }
    if (coord.speed != null) {
      gpx += `          <speed>${coord.speed.toFixed(2)}</speed>\n`;
    }
    if (coord.heading != null) {
      gpx += `          <heading>${coord.heading.toFixed(1)}</heading>\n`;
    }
    gpx += '        </extensions>\n';

    gpx += '      </trkpt>\n';
  });

  gpx += '    </trkseg>\n';
  gpx += '  </trk>\n';
  gpx += '</gpx>';

  return gpx;
}
