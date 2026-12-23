"""Read Trails.gpx (v1 schema with the snowtrails st: namespace) and emit
all_trails.json + all_markers.json for the mobile app.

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
"""

import json
import os

import gpxpy
from trail_stats import Elevations, densify, describe, trail_stats

GPX_FILEPATH = os.environ.get(
    "SNOWTRAILS_GPX", os.path.join(os.path.dirname(__file__), "Trails.gpx")
)
JSON_OUTPUT_DIR = os.path.join(os.path.dirname(__file__), "json")

ST_NS = "{https://snowtrails.app/gpx/v1}"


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


def parse_waypoint(wpt):
    trail_id = get_ext(wpt.extensions, "trailId")
    if not trail_id:
        raise ValueError(f"waypoint at ({wpt.latitude}, {wpt.longitude}) missing st:trailId")
    return {
        "trailId": trail_id,
        "symbol": (wpt.symbol or "").strip(),
        "latitude": wpt.latitude,
        "longitude": wpt.longitude,
    }


def trail_description(trail, elevations):
    if not trail["showDistance"]:
        return ""
    points = densify([(p.latitude, p.longitude) for p in trail["segment"].points])
    return describe(trail_stats(points, elevations.for_points(points)))


def trails_geojson(trails, elevations):
    features = []
    for trail in trails:
        coords = [[p.longitude, p.latitude] for p in trail["segment"].points]
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": coords},
            "properties": {
                "id": trail["id"],
                "trailName": trail["name"],
                "trailDescription": trail_description(trail, elevations),
                "color": trail["color"],
                "isDotted": trail["isDotted"],
            },
        })
    return {"type": "FeatureCollection", "features": features}


def markers_geojson(waypoints, trails_by_id):
    features = []
    for w in waypoints:
        trail = trails_by_id.get(w["trailId"])
        if not trail:
            print(f"  [WARN] marker references unknown trailId {w['trailId']!r} — skipping")
            continue
        marker_id = str(w["latitude"] + w["longitude"]).split(".")[1][-6:]
        features.append({
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [w["longitude"], w["latitude"]]},
            "properties": {
                "id": marker_id,
                "trailName": trail["name"],
                "iconType": w["symbol"],
            },
        })
    return {"type": "FeatureCollection", "features": features}


def write_json_file(data, filename):
    out_path = os.path.join(JSON_OUTPUT_DIR, filename)
    with open(out_path, "w") as outfile:
        json.dump(data, outfile)
    print(f"Wrote {filename} ({len(data['features'])} features)")


def main():
    os.makedirs(JSON_OUTPUT_DIR, exist_ok=True)

    print(f"Loading {GPX_FILEPATH}")
    with open(GPX_FILEPATH, "r", encoding="utf-8-sig") as f:
        gpx = gpxpy.parse(f)

    print("\n### PARSING TRAILS ###")
    trails = [parse_track(t) for t in gpx.tracks]
    for t in trails:
        print(f"  {t['name']} ({t['color']}) [{t['id']}]")
    trails_by_id = {t["id"]: t for t in trails}

    print("\n### PARSING MARKERS ###")
    waypoints = [parse_waypoint(w) for w in gpx.waypoints]
    for w in waypoints:
        print(f"  {w['trailId']} - {w['symbol']}")

    print("\n### GENERATING GEOJSON ###")
    write_json_file(trails_geojson(trails, Elevations()), "all_trails.json")
    write_json_file(markers_geojson(waypoints, trails_by_id), "all_markers.json")
    print("\nDone!")


if __name__ == "__main__":
    main()
