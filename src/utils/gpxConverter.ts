import * as Application from 'expo-application';
import * as Device from 'expo-device';
import type { Coordinate, RecordingStats } from '../types';
import { formatDistance, formatDuration, formatElevation } from './formatters';

export interface RecordingMetadata extends RecordingStats {
  /** When the recording started, as Unix time in milliseconds. */
  timestamp: number;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

const formatTimestamp = (timestamp: number) => new Date(timestamp).toISOString();

/** Serializes a recorded route as GPX 1.1, with SnowTrails extensions. */
export function generateGPX(coordinates: Coordinate[], metadata: RecordingMetadata): string {
  const { distance, elevationGain, elapsedTime, timestamp } = metadata;

  const appVersion = Application.nativeApplicationVersion ?? 'unknown';
  const platform = Device.osName ?? 'Unknown';
  const osVersion = Device.osVersion ?? '';
  const description = `Distance: ${formatDistance(distance)}km, Elevation: ${formatElevation(elevationGain)}m, Duration: ${formatDuration(elapsedTime)}`;

  // Build GPX XML
  let gpx = '<?xml version="1.0" encoding="UTF-8"?>\n';
  gpx += '<gpx version="1.1" creator="SnowTrails" ';
  gpx += 'xmlns="http://www.topografix.com/GPX/1/1" ';
  gpx += 'xmlns:st="http://snowtrails.app/gpx/extensions/v1" ';
  gpx += 'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ';
  gpx += 'xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">\n';

  // Metadata
  gpx += '  <metadata>\n';
  gpx += '    <name>SnowTrails Recording</name>\n';
  gpx += `    <desc>${escapeXml(description)}</desc>\n`;
  gpx += `    <time>${formatTimestamp(timestamp)}</time>\n`;
  gpx += '    <extensions>\n';
  gpx += `      <st:distance>${distance}</st:distance>\n`;
  gpx += `      <st:elevationGain>${elevationGain}</st:elevationGain>\n`;
  gpx += `      <st:duration>${elapsedTime}</st:duration>\n`;
  gpx += `      <st:device>${escapeXml(platform)} ${escapeXml(osVersion)}</st:device>\n`;
  gpx += `      <st:app>SnowTrails ${escapeXml(appVersion)}</st:app>\n`;
  gpx += '    </extensions>\n';
  gpx += '  </metadata>\n';

  // Track
  gpx += '  <trk>\n';
  gpx += '    <name>SnowTrails Route</name>\n';
  gpx += '    <trkseg>\n';

  // Track points
  coordinates.forEach((coord) => {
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
      gpx += `          <st:accuracy>${coord.accuracy.toFixed(1)}</st:accuracy>\n`;
    }
    // The phone's own altitude reading; <ele> is the corrected height
    if (coord.rawAltitude != null) {
      gpx += `          <st:rawEle>${coord.rawAltitude.toFixed(1)}</st:rawEle>\n`;
    }
    if (coord.verticalAccuracy != null) {
      gpx += `          <st:verticalAccuracy>${coord.verticalAccuracy.toFixed(1)}</st:verticalAccuracy>\n`;
    }
    if (coord.speed != null) {
      // Speed cannot be negative - use 0.0 if speed is negative (unavailable)
      const speed = coord.speed < 0 ? 0.0 : coord.speed;
      gpx += `          <st:speed>${speed.toFixed(2)}</st:speed>\n`;
    }
    if (coord.heading != null) {
      gpx += `          <st:heading>${coord.heading.toFixed(1)}</st:heading>\n`;
    }
    gpx += '        </extensions>\n';

    gpx += '      </trkpt>\n';
  });

  gpx += '    </trkseg>\n';
  gpx += '  </trk>\n';
  gpx += '</gpx>';

  return gpx;
}
