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
from calculate_length import get_trail_data

GPX_FILEPATH = os.environ.get(
    "SNOWTRAILS_GPX", os.path.join(os.path.dirname(__file__), "Trails.gpx")
)
JSON_OUTPUT_DIR = os.path.join(os.path.dirname(__file__), "json")
DISTANCE_CACHE_PATH = os.path.join(os.path.dirname(__file__), "trail_distance_cache.json")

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


def update_distance_cache(trail_name, distance_cache):
    distance_data = get_trail_data(trail_name)
    distance = distance_data["distance"]
    elv_gain = distance_data["elevation_data"]["gain"]
    elv_descent = distance_data["elevation_data"]["descent"]

    distance_cache[trail_name] = {
        "distance": (
            f"{round(distance / 1000, 2)}km" if distance > 1000 else f"{int(round(distance, 0))}m"
        ),
        "elv_gain": f"{int(round(elv_gain, 0))}m",
        "elv_descent": f"{int(round(elv_descent, 0))}m",
    }
    json.dump(distance_cache, open(DISTANCE_CACHE_PATH, "w"))


def trail_description(trail, distance_cache):
    if not trail["showDistance"]:
        return ""
    cached = distance_cache.get(trail["name"], {})
    distance = cached.get("distance", "")
    elv_gain = cached.get("elv_gain", "")
    elv_descent = cached.get("elv_descent", "")
    if not distance:
        return ""
    return f"{distance}  -  {elv_gain}↑ {elv_descent}↓"


def trails_geojson(trails, distance_cache):
    features = []
    for trail in trails:
        coords = [[p.longitude, p.latitude] for p in trail["segment"].points]
        features.append({
            "type": "Feature",
            "geometry": {"type": "LineString", "coordinates": coords},
            "properties": {
                "id": trail["id"],
                "trailName": trail["name"],
                "trailDescription": trail_description(trail, distance_cache),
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

    try:
        distance_cache = json.load(open(DISTANCE_CACHE_PATH, "r"))
    except (IOError, ValueError):
        print("Distance cache not found, starting empty")
        distance_cache = {}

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
    write_json_file(trails_geojson(trails, distance_cache), "all_trails.json")
    write_json_file(markers_geojson(waypoints, trails_by_id), "all_markers.json")
    print("\nDone!")


if __name__ == "__main__":
    main()
