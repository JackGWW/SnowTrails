"""Build a single-file shareable heatmap HTML from a processed season GPX.

Reads the cleaned per-season GPX produced by `process_recordings.py`
(default: `data/recordings/season_2025-2026.gpx`), bins each track segment's
points into a ~5.5 m lat/lon grid, counts how many distinct segments visit
each cell, then inlines the result alongside the trail GeoJSON into a
self-contained Mapbox GL JS page.

Usage:
    python data/build_season_heatmap.py
    python data/build_season_heatmap.py data/recordings/season_2023-2024.gpx
"""

from __future__ import annotations

import json
import math
import re
import sys
import xml.etree.ElementTree as ET
from collections import Counter
from pathlib import Path

GPX_NS = "http://www.topografix.com/GPX/1/1"
GRID_DEG = 5e-5  # ~5.5 m at 44.5N, both axes within ~30%
MIN_STEP_M = 8.0  # drop trkpts closer than this within a single segment

DATA_DIR = Path(__file__).resolve().parent
TRAIL_JSON = DATA_DIR / "json" / "all_trails.json"
LABEL_JSON = DATA_DIR / "json" / "trail_labels.json"
OUTPUT_DIR = DATA_DIR / "heatmap"
DEFAULT_SEASON_GPX = DATA_DIR / "recordings" / "season_2025-2026.gpx"
INITIAL_ZOOM = 13.5  # ~1 above the natural fitBounds zoom for the trail bbox


def aggregate_season(season_gpx: Path) -> dict:
    """Walk the processed season GPX once and return heatmap + summary stats.

    For each <trkseg>:
      - heatmap grid increments once per cell visited (deduped within segment)
      - full-resolution flat-earth distance is summed
      - the first trkpt's date contributes to the unique-days set
    Track <name> elements map back to source recording filenames so we can
    report the recording count.
    """
    root = ET.parse(season_gpx).getroot()
    grid: Counter[tuple[int, int]] = Counter()
    recordings: set[str] = set()
    days: set[str] = set()
    total_distance_m = 0.0
    n_segments = 0
    n_thinned = 0

    for trk in root.iter(f"{{{GPX_NS}}}trk"):
        name_el = trk.find(f"{{{GPX_NS}}}name")
        if name_el is not None and name_el.text:
            recordings.add(name_el.text)

        for trkseg in trk.iter(f"{{{GPX_NS}}}trkseg"):
            prev_lat = prev_lon = None  # full-resolution, for distance
            thin_lat = thin_lon = None  # thinned, for heatmap cells
            cells: set[tuple[int, int]] = set()
            seg_day: str | None = None
            seg_distance = 0.0
            seg_thinned = 0

            for trkpt in trkseg.iter(f"{{{GPX_NS}}}trkpt"):
                try:
                    lat = float(trkpt.attrib["lat"])
                    lon = float(trkpt.attrib["lon"])
                except (KeyError, ValueError):
                    continue

                if seg_day is None:
                    time_el = trkpt.find(f"{{{GPX_NS}}}time")
                    if time_el is not None and time_el.text:
                        seg_day = time_el.text[:10]

                if prev_lat is not None:
                    dlat_m = (lat - prev_lat) * 111_320.0
                    dlon_m = (lon - prev_lon) * 111_320.0 * math.cos(math.radians(lat))
                    seg_distance += math.sqrt(dlat_m * dlat_m + dlon_m * dlon_m)
                prev_lat, prev_lon = lat, lon

                if thin_lat is not None:
                    dlat_m = (lat - thin_lat) * 111_320.0
                    dlon_m = (lon - thin_lon) * 111_320.0 * math.cos(math.radians(lat))
                    if dlat_m * dlat_m + dlon_m * dlon_m < MIN_STEP_M * MIN_STEP_M:
                        continue
                thin_lat, thin_lon = lat, lon
                seg_thinned += 1
                cells.add((round(lat / GRID_DEG), round(lon / GRID_DEG)))

            if not cells:
                continue
            n_segments += 1
            n_thinned += seg_thinned
            total_distance_m += seg_distance
            if seg_day:
                days.add(seg_day)
            for cell in cells:
                grid[cell] += 1

    return {
        "grid": grid,
        "n_recordings": len(recordings),
        "n_segments": n_segments,
        "n_thinned": n_thinned,
        "n_days": len(days),
        "total_distance_m": total_distance_m,
    }


def grid_to_geojson(grid: Counter[tuple[int, int]]) -> dict:
    return {
        "type": "FeatureCollection",
        "features": [
            {
                "type": "Feature",
                "properties": {"w": count},
                "geometry": {
                    "type": "Point",
                    "coordinates": [round(lon_i * GRID_DEG, 6), round(lat_i * GRID_DEG, 6)],
                },
            }
            for (lat_i, lon_i), count in grid.items()
        ],
    }


def trails_center(trails_geojson: dict) -> list[float]:
    """[lon, lat] midpoint of the trail map bbox — used for the initial view."""
    lats: list[float] = []
    lons: list[float] = []
    for f in trails_geojson["features"]:
        if f["geometry"]["type"] == "LineString":
            for c in f["geometry"]["coordinates"]:
                lons.append(c[0])
                lats.append(c[1])
    return [
        round((min(lons) + max(lons)) / 2, 6),
        round((min(lats) + max(lats)) / 2, 6),
    ]


HTML_TEMPLATE = r"""<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>SnowTrails Heatmap — __SEASON_LABEL__</title>
  <link href="https://api.mapbox.com/mapbox-gl-js/v3.7.0/mapbox-gl.css" rel="stylesheet" />
  <style>
    html, body { margin: 0; padding: 0; height: 100%; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif; }
    #map { position: absolute; inset: 0; }
    .panel {
      position: absolute; top: 12px; right: 12px;
      background: rgba(255, 255, 255, 0.96);
      padding: 12px 14px;
      border-radius: 10px;
      box-shadow: 0 4px 14px rgba(0, 0, 0, 0.18);
      font-size: 13px;
      min-width: 190px;
      z-index: 1;
    }
    .panel h1 { font-size: 14px; margin: 0 0 4px; }
    .panel .meta { color: #666; font-size: 11px; margin-bottom: 10px; line-height: 1.4; }
    .panel .heading {
      font-weight: 600; font-size: 10px; text-transform: uppercase;
      color: #888; letter-spacing: 0.6px; margin: 6px 0 4px;
    }
    .panel label { display: block; padding: 3px 0; cursor: pointer; }
    .panel input { margin-right: 6px; vertical-align: middle; }
    .panel hr { border: none; border-top: 1px solid #eee; margin: 8px 0; }
    .legend { display: flex; align-items: center; gap: 6px; margin-top: 8px; font-size: 11px; color: #555; }
    .legend .bar {
      flex: 1; height: 8px; border-radius: 4px;
      background: linear-gradient(to right, rgba(0,128,255,0.5), rgba(0,255,255,0.7), rgba(0,255,0,0.8), rgba(255,255,0,0.9), rgba(255,128,0,0.95), rgba(255,0,0,1));
    }
  </style>
</head>
<body>
  <div id="map"></div>
  <div class="panel">
    <h1>SnowTrails · __SEASON_LABEL__</h1>
    <div class="meta">__N_RECORDINGS__ recordings · __N_DAYS__ days · __TOTAL_KM__ km</div>
    <div class="heading">Basemap</div>
    <label><input type="radio" name="base" value="satellite" checked> Satellite</label>
    <label><input type="radio" name="base" value="custom"> Topographic</label>
    <hr>
    <div class="heading">Layers</div>
    <label><input type="checkbox" id="toggle-heat" checked> Heatmap</label>
    <label><input type="checkbox" id="toggle-trails"> Trail overlay</label>
    <div class="legend"><span>less</span><span class="bar"></span><span>more</span></div>
  </div>
  <script src="https://api.mapbox.com/mapbox-gl-js/v3.7.0/mapbox-gl.js"></script>
  <script>
    const TRAILS = __TRAILS_JSON__;
    const LABELS = __LABELS_JSON__;
    const HEAT = __HEAT_JSON__;
    const STYLES = {
      satellite: 'mapbox://styles/mapbox/satellite-streets-v12',
      custom: 'mapbox://styles/jackgww/ckixum56n651w19npcrja4rnq',
    };
    mapboxgl.accessToken = 'pk.eyJ1IjoiamFja2d3dyIsImEiOiJja2l4dDZ5bnIxZTh1MnNwZmdxODA4cjU1In0.QruuU5HoAnwNtt0UE45GSg';

    const map = new mapboxgl.Map({
      container: 'map',
      style: STYLES.satellite,
      center: __INITIAL_CENTER__,
      zoom: __INITIAL_ZOOM__,
      bearing: 220,
    });
    map.addControl(new mapboxgl.NavigationControl({ visualizePitch: false }), 'top-left');
    map.addControl(new mapboxgl.FullscreenControl(), 'top-left');
    map.addControl(new mapboxgl.ScaleControl({ unit: 'metric' }), 'bottom-left');

    function addLayers() {
      if (!map.getSource('trails')) {
        map.addSource('trails', { type: 'geojson', data: TRAILS });
      }
      if (!map.getSource('labels')) {
        map.addSource('labels', { type: 'geojson', data: LABELS });
      }
      if (!map.getSource('heat')) {
        map.addSource('heat', { type: 'geojson', data: HEAT });
      }
      if (!map.getLayer('heat-layer')) {
        map.addLayer({
          id: 'heat-layer',
          type: 'heatmap',
          source: 'heat',
          paint: {
            'heatmap-weight': [
              'interpolate', ['linear'], ['get', 'w'],
              0, 0,
              __W_LOW__, 0.25,
              __W_MID__, 0.6,
              __W_HIGH__, 1,
            ],
            'heatmap-intensity': [
              'interpolate', ['linear'], ['zoom'],
              12, 0.6,
              15, 1.0,
              17, 1.6,
            ],
            'heatmap-color': [
              'interpolate', ['linear'], ['heatmap-density'],
              0, 'rgba(0, 0, 255, 0)',
              0.1, 'rgba(0, 128, 255, 0.5)',
              0.3, 'rgba(0, 255, 255, 0.65)',
              0.5, 'rgba(0, 255, 0, 0.75)',
              0.7, 'rgba(255, 255, 0, 0.85)',
              0.85, 'rgba(255, 128, 0, 0.95)',
              1, 'rgba(255, 0, 0, 1)',
            ],
            'heatmap-radius': [
              'interpolate', ['linear'], ['zoom'],
              12, 4,
              14, 10,
              16, 18,
              18, 30,
            ],
            'heatmap-opacity': 0.85,
          },
        });
      }
      if (!map.getLayer('trails-halo')) {
        map.addLayer({
          id: 'trails-halo',
          type: 'line',
          source: 'trails',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': '#ffffff',
            'line-width': ['interpolate', ['linear'], ['zoom'], 12, 1.4, 15, 2.8, 18, 5.5],
            'line-opacity': 0.8,
            'line-blur': 0.4,
          },
        });
      }
      if (!map.getLayer('trails-line')) {
        map.addLayer({
          id: 'trails-line',
          type: 'line',
          source: 'trails',
          filter: ['!=', ['get', 'isDotted'], true],
          layout: { 'line-cap': 'round', 'line-join': 'round' },
          paint: {
            'line-color': ['coalesce', ['get', 'color'], '#222222'],
            'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.7, 15, 1.4, 18, 2.8],
            'line-opacity': 1,
          },
        });
      }
      if (!map.getLayer('trails-line-dotted')) {
        map.addLayer({
          id: 'trails-line-dotted',
          type: 'line',
          source: 'trails',
          filter: ['==', ['get', 'isDotted'], true],
          layout: { 'line-cap': 'butt', 'line-join': 'round' },
          paint: {
            'line-color': ['coalesce', ['get', 'color'], '#222222'],
            'line-width': ['interpolate', ['linear'], ['zoom'], 12, 0.7, 15, 1.4, 18, 2.8],
            'line-opacity': 1,
            'line-dasharray': [1.5, 1.5],
          },
        });
      }
      if (!map.getLayer('trails-labels')) {
        map.addLayer({
          id: 'trails-labels',
          type: 'symbol',
          source: 'labels',
          layout: {
            'symbol-placement': 'line-center',
            'text-field': ['get', 'trailName'],
            'text-font': ['Open Sans Bold', 'Arial Unicode MS Bold'],
            'text-size': ['interpolate', ['linear'], ['zoom'], 13, 10, 16, 13, 18, 16],
            'text-rotation-alignment': 'viewport',
            'text-pitch-alignment': 'viewport',
            'text-allow-overlap': false,
            'text-padding': 2,
          },
          paint: {
            'text-color': '#ffffff',
            'text-halo-color': 'rgba(0, 0, 0, 0.85)',
            'text-halo-width': 1.6,
            'text-halo-blur': 0.4,
          },
        });
      }
      applyVisibility();
    }

    const TRAIL_LAYERS = ['trails-halo', 'trails-line', 'trails-line-dotted', 'trails-labels'];

    function applyVisibility() {
      const heat = document.getElementById('toggle-heat').checked;
      const trails = document.getElementById('toggle-trails').checked;
      if (map.getLayer('heat-layer')) {
        map.setLayoutProperty('heat-layer', 'visibility', heat ? 'visible' : 'none');
      }
      for (const id of TRAIL_LAYERS) {
        if (map.getLayer(id)) {
          map.setLayoutProperty(id, 'visibility', trails ? 'visible' : 'none');
        }
      }
    }

    map.on('load', addLayers);
    map.on('style.load', addLayers);

    document.getElementById('toggle-heat').addEventListener('change', applyVisibility);
    document.getElementById('toggle-trails').addEventListener('change', applyVisibility);
    document.querySelectorAll('input[name="base"]').forEach((input) => {
      input.addEventListener('change', (e) => {
        if (e.target.checked) map.setStyle(STYLES[e.target.value]);
      });
    });
  </script>
</body>
</html>
"""


def weight_breakpoints(grid: Counter[tuple[int, int]]) -> tuple[int, int, int]:
    """Pick (low, mid, high) cell-count breakpoints scaled to this season.

    Anchored on the busiest cell so the heatmap saturates at the most-skied
    spot regardless of overall traffic volume.
    """
    if not grid:
        return 1, 5, 20
    high = max(grid.values())
    return max(1, high // 8), max(2, high // 3), max(3, high)


def render(
    season_label: str,
    stats: dict,
    trails: dict,
    labels: dict,
    heat: dict,
    center: list[float],
    weights: tuple[int, int, int],
) -> str:
    w_low, w_mid, w_high = weights
    return (
        HTML_TEMPLATE
        .replace("__SEASON_LABEL__", season_label)
        .replace("__N_RECORDINGS__", str(stats["n_recordings"]))
        .replace("__N_DAYS__", str(stats["n_days"]))
        .replace("__TOTAL_KM__", f"{stats['total_distance_m'] / 1000:.1f}")
        .replace("__INITIAL_CENTER__", json.dumps(center))
        .replace("__INITIAL_ZOOM__", str(INITIAL_ZOOM))
        .replace("__W_LOW__", str(w_low))
        .replace("__W_MID__", str(w_mid))
        .replace("__W_HIGH__", str(w_high))
        .replace("__TRAILS_JSON__", json.dumps(trails, separators=(",", ":")))
        .replace("__LABELS_JSON__", json.dumps(labels, separators=(",", ":")))
        .replace("__HEAT_JSON__", json.dumps(heat, separators=(",", ":")))
    )


def parse_season_from_filename(path: Path) -> tuple[str, str]:
    """Return (season_label, slug) from `season_2025-2026.gpx`-style names."""
    m = re.match(r"season_(\d{4})-(\d{4})", path.stem)
    if m:
        return f"{m.group(1)}/{m.group(2)[-2:]}", f"{m.group(1)}-{m.group(2)}"
    return path.stem, path.stem


def main() -> None:
    args = sys.argv[1:]
    season_gpx = Path(args[0]) if args else DEFAULT_SEASON_GPX
    if not season_gpx.is_file():
        sys.exit(f"Season GPX not found: {season_gpx}")

    season_label, slug = parse_season_from_filename(season_gpx)

    print(f"Aggregating {season_label} from {season_gpx.relative_to(DATA_DIR.parent)}")
    stats = aggregate_season(season_gpx)
    grid = stats["grid"]
    print(
        f"  {stats['n_recordings']} recordings · {stats['n_days']} days · "
        f"{stats['total_distance_m'] / 1000:.1f} km · "
        f"{stats['n_segments']} segments · {len(grid):,} grid cells"
    )
    if grid:
        print(f"  per-cell visit count: max {max(grid.values())} · mean {sum(grid.values()) / len(grid):.2f}")

    heat_geojson = grid_to_geojson(grid)
    trails_geojson = json.loads(TRAIL_JSON.read_text())
    labels_geojson = json.loads(LABEL_JSON.read_text())
    center = trails_center(trails_geojson)
    print(f"  initial view: center {center} · zoom {INITIAL_ZOOM}")

    weights = weight_breakpoints(grid)
    print(f"  heatmap weight breakpoints: {weights}")

    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    out_path = OUTPUT_DIR / f"season-{slug}.html"
    out_path.write_text(
        render(season_label, stats, trails_geojson, labels_geojson, heat_geojson, center, weights)
    )
    print(f"Wrote {out_path.relative_to(DATA_DIR.parent)} ({out_path.stat().st_size / 1024:.0f} KB)")


if __name__ == "__main__":
    main()
