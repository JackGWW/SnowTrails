"""Read Trails.gpx (v1 schema with the snowtrails st: namespace) and emit
all_trails.json, steep_chevrons.json, trail_labels.json and trail_network.json for the mobile app.
The routes in the last one come from routes.json.

Schema:
  <trk>
    <name>...</name>
    <extensions>
      <st:id>slug</st:id>
      <st:color>#hex</st:color>
      <st:style>solid|dotted</st:style>
      <st:showDistance>true|false</st:showDistance>
    </extensions>
    <trkseg>...</trkseg>
  </trk>

  <wpt lat=".." lon="..">
    <sym>Circle|Square|Diamond</sym>
    <extensions><st:trailId>slug</st:trailId></extensions>
  </wpt>

The waypoints are the paper map's difficulty marks. The app doesn't use them: it shows where trails
are steep instead, which steepness.py works out from the ground heights.
"""

import json
import os

import gpxpy
from descriptions import load_descriptions, problems
from network import Network
from routes import load_routes, network_json
from steepness import chevrons, steep_sections
from trail_stats import Elevations, densify, is_hill, resample, smooth, trail_stats

GPX_FILEPATH = os.environ.get(
    "SNOWTRAILS_GPX", os.path.join(os.path.dirname(__file__), "Trails.gpx")
)
JSON_OUTPUT_DIR = os.path.join(os.path.dirname(__file__), "json")

ST_NS = "{https://snowtrails.app/gpx/v1}"

PROFILE_POINTS = 60

# Names follow a smoothed copy of each trail, because text can't bend around tight switchbacks.
LABEL_SPACING_M = 15
LABEL_SMOOTHING_POINTS = 8


def get_ext(extensions, tag):
    """Lookup an st: extension tag's text. gpxpy stores extensions as parsed Element nodes."""
    for ext in extensions or []:
        match = ext.find(f"{ST_NS}{tag}")
        if match is not None and match.text is not None:
            return match.text
        # gpxpy may give us the tag itself if there's no wrapper
        if ext.tag == f"{ST_NS}{tag}":
            return ext.text
    return None


def parse_track(track):
    tag_id = get_ext(track.extensions, "id")
    color = get_ext(track.extensions, "color")
    style = get_ext(track.extensions, "style") or "solid"
    show_distance = (get_ext(track.extensions, "showDistance") or "true").lower() == "true"

    if not tag_id or not color:
        raise ValueError(f"track {track.name!r} missing st:id or st:color")

    return {
        "id": tag_id,
        "name": track.name.strip(),
        "color": color,
        "isDotted": style == "dotted",
        "showDistance": show_distance,
        "segment": track.segments[0],
    }


def lat_lons(trail):
    return [(p.latitude, p.longitude) for p in trail["segment"].points]


def add_ground(trail, elevations):
    """Add points and heights along the ground, going uphill whichever way the trail was drawn."""
    points = densify(lat_lons(trail))
    heights = elevations.for_points(points)
    is_drawn_downhill = heights[-1] < heights[0]
    if is_drawn_downhill:
        points.reverse()
        heights.reverse()
    # Ski trails are left out, because the marks are for people on snowshoes.
    sections = [] if trail["isDotted"] else steep_sections(points, heights)
    return {
        **trail,
        "isDrawnDownhill": is_drawn_downhill,
        "points": points,
        "heights": heights,
        "steepSections": sections,
        "stats": trail_stats(points, heights),
    }


def trail_details(trail):
    """Length and climb, going up the hill."""
    if not trail["showDistance"]:
        return None
    stats = trail["stats"]
    return {
        "length": round(stats["distance"]),
        "climb": round(stats["gain"]),
        "descent": round(stats["descent"]),
    }


def trail_profile(trail):
    """Evenly spaced heights, going up the hill."""
    if trail["isDotted"]:
        return None
    samples = resample(trail["points"], trail["heights"], PROFILE_POINTS)
    return [round(height, 1) for _, height in samples]


def trails_geojson(trails, descriptions):
    features = []
    for trail in trails:
        coords = [[p.longitude, p.latitude] for p in trail["segment"].points]
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": coords},
            "properties": {
                "id": trail["id"],
                "trailName": trail["name"],
                "color": trail["color"],
                "isDotted": trail["isDotted"],
                "isDrawnDownhill": trail["isDrawnDownhill"],
                "description": descriptions[trail["id"]]["text"],
                "isHill": is_hill(trail["heights"]),
                "steepSections": [
                    {
                        "start": round(section["start"], 4),
                        "end": round(section["end"], 4),
                        "isVerySteep": section["isVerySteep"],
                        "isDrop": section["isDrop"],
                    }
                    for section in trail["steepSections"]
                ],
                "details": trail_details(trail),
                "profile": trail_profile(trail),
            },
        })
    return {"type": "FeatureCollection", "features": features}


def chevrons_geojson(trails):
    """Marks along every steep section, each pointing uphill."""
    features = []
    for trail in trails:
        for section in trail["steepSections"]:
            for (lat, lon), direction, rank in chevrons(section):
                features.append({
                    "type": "Feature",
                    "geometry": {"type": "Point", "coordinates": [round(lon, 6), round(lat, 6)]},
                    "properties": {
                        "trailId": trail["id"],
                        "bearing": round(direction),
                        "rank": rank,
                        "isVerySteep": section["isVerySteep"],
                    },
                })
    return {"type": "FeatureCollection", "features": features}


def labels_geojson(trails):
    features = []
    for trail in trails:
        # Short links are named after where they go ("To River"), which only adds clutter.
        if trail["isDotted"] or trail["name"].startswith("To "):
            continue
        points = lat_lons(trail)
        length = trail_stats(points, [0] * len(points))["distance"]
        count = max(2, round(length / LABEL_SPACING_M) + 1)
        line = [point for point, _ in resample(points, [0] * len(points), count)]
        features.append({
            "type": "Feature",
            "geometry": {
                "type": "LineString",
                "coordinates": [
                    [round(lon, 6), round(lat, 6)]
                    for lat, lon in smooth(line, LABEL_SMOOTHING_POINTS)
                ],
            },
            "properties": {"id": trail["id"], "trailName": trail["name"]},
        })
    return {"type": "FeatureCollection", "features": features}


def write_json_file(data, filename):
    out_path = os.path.join(JSON_OUTPUT_DIR, filename)
    with open(out_path, "w") as outfile:
        json.dump(data, outfile)
    print(f"Wrote {filename} ({os.path.getsize(out_path) // 1024} kB)")


def main():
    os.makedirs(JSON_OUTPUT_DIR, exist_ok=True)

    print(f"Loading {GPX_FILEPATH}")
    with open(GPX_FILEPATH, "r", encoding="utf-8-sig") as f:
        gpx = gpxpy.parse(f)

    print("\n### PARSING TRAILS ###")
    trails = [parse_track(t) for t in gpx.tracks]
    for t in trails:
        print(f"  {t['name']} ({t['color']}) [{t['id']}]")

    print("\n### MEASURING ###")
    elevations = Elevations()
    trails = [add_ground(t, elevations) for t in trails]
    sections = [section for t in trails for section in t["steepSections"]]
    print(f"  {len(sections)} steep sections, {sum(s['length'] for s in sections):.0f} m in total")

    descriptions = load_descriptions()
    measured = {t["id"]: (t["stats"]["distance"], t["stats"]["gain"]) for t in trails}
    if found := problems(descriptions, measured):
        raise SystemExit("\nFix data/descriptions.json first:\n  " + "\n  ".join(found))

    print("\n### JOINING UP THE TRAILS ###")
    definition = load_routes()
    # The ski trails aren't for walking on.
    network = Network(
        [t for t in trails if not t["isDotted"]],
        [(path["from"], path["to"]) for path in definition["paths"]],
        elevations,
    )
    print(f"  {len(network.stretches)} stretches between {len(network.junctions)} junctions")
    trail_network = network_json(network, definition)

    print("\n### GENERATING JSON ###")
    write_json_file(trails_geojson(trails, descriptions), "all_trails.json")
    write_json_file(chevrons_geojson(trails), "steep_chevrons.json")
    write_json_file(labels_geojson(trails), "trail_labels.json")
    write_json_file(trail_network, "trail_network.json")
    print("\nDone!")


if __name__ == "__main__":
    main()
