/**
 * Returns marker size based on Mapbox zoom level.
 * Higher zoom = more zoomed in = larger markers.
 * Lower zoom = more zoomed out = smaller markers.
 *
 * @param {number} zoom - The Mapbox zoom level (typically 12-18)
 * @returns {number} The marker size in pixels
 */
export const getMarkerSizeForZoom = (zoom) => {
  switch (true) {
    case (zoom >= 18): return 35;
    case (zoom >= 17.5): return 32;
    case (zoom >= 17): return 29;
    case (zoom >= 16.5): return 26;
    case (zoom >= 16): return 23;
    case (zoom >= 15.5): return 20;
    case (zoom >= 15): return 18;
    case (zoom >= 14.5): return 16;
    case (zoom >= 14): return 14;
    case (zoom >= 13.5): return 11;
    case (zoom >= 13): return 9;
    case (zoom >= 12.5): return 7;
    case (zoom >= 12): return 6;
    default: return 5;
  }
};

