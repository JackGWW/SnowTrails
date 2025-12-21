import os
import gpxpy
import json
from calculate_length import get_trail_data

# Script reads a GPX file with all the trail and marker data and generates consolidated GeoJSON files.
# 1. Load GPX file
# 2. Parse trail and marker data
# 3. Generate all_trails.json for TrailsLayer
# 4. Generate all_markers.json for AllTrailMarkers

# REQUIRED DATA FORMATTING
# Markers - Use the correct symbol for the marker
#   The name must be the same as the trail - for multiple markers add a (#) to the end
#
# Trails - Set the name to be <Trail Name> - <Color>

# Script Parameters
gpx_filepath = os.path.join(os.path.dirname(__file__), "Trails.gpx")
json_output_dir = os.path.join(os.path.dirname(__file__), "json")

color_mapping = {
    "green": "#388E3C",
    "blue": "#2962FF",
    "red": "#D50000",
    "orange": "#FF9100",
    "yellow": "#FFEA00",
    "magenta": "magenta",
    "pink": "magenta",
    "black": "#212121",
    "grey": "#989898",
    "dark grey": "#696969", 
    "light blue": "#0CE1F1",
    "purple": "#9400D3"
}

# Don't show trail distance for specific trails
trail_description_blacklist = ["Bruce Trail", "Cross Country Ski Trail", "Cross Country Loop"]

# Create some trails as dotted lines
dotted_line_trails = ["Cross Country Ski Trail"]

# Cached trail distance
distance_cache_file_name = 'trail_distance_cache.json'
distance_cache_file_path = os.path.join(os.path.dirname(__file__), distance_cache_file_name)


def stripped_name(name, include_nums=False):
    if include_nums:
        return ''.join(c for c in name if c.isalnum())
    else:
        return ''.join(c for c in name if c.isalpha())


def update_distance_cache(trail_name):
    distance_data = get_trail_data(trail_name)
        
    distance = distance_data.get("distance")
    elv_gain = distance_data.get("elevation_data").get("gain")
    elv_descent = distance_data.get("elevation_data").get("descent")
    
    distance_cache[trail_name] = {}
    if distance > 1000:
        distance_cache[trail_name]["distance"] = f"{round(distance/1000, 2)}km"
    else:
        distance_cache[trail_name]["distance"] = f"{int(round(distance, 0))}m"
    distance_cache[trail_name]["elv_gain"] = f"{int(round(elv_gain, 0))}m"
    distance_cache[trail_name]["elv_descent"] = f"{int(round(elv_descent, 0))}m"
    
    json.dump(distance_cache, open(distance_cache_file_path, 'w'))


def generate_trail_description(trail_name, distance, elv_gain, elv_descent):
    if trail_name in trail_description_blacklist:
        return ""
    return "{distance}  -  {elv_gain}↑ {elv_descent}↓".format(
        distance=distance, elv_gain=elv_gain, elv_descent=elv_descent
    )


def generate_all_trails_geojson(trail_data, distance_cache):
    """Generate GeoJSON FeatureCollection with all trails as LineStrings."""
    features = []
    
    for filename, data in trail_data.items():
        trail_name = data["name"]
        segment = data["segment"]
        color = data["color"]
        
        # Get description
        if trail_name not in trail_description_blacklist and trail_name in distance_cache:
            distance = distance_cache.get(trail_name, {}).get("distance", "")
            elv_gain = distance_cache.get(trail_name, {}).get("elv_gain", "")
            elv_descent = distance_cache.get(trail_name, {}).get("elv_descent", "")
            description = generate_trail_description(trail_name, distance, elv_gain, elv_descent)
        else:
            description = ""
        
        # Convert segment points to GeoJSON coordinates
        coordinates = [[point.longitude, point.latitude] for point in segment.points]
        
        # Check if this is a dotted line trail
        is_dotted = trail_name in dotted_line_trails
        
        feature = {
            "type": "Feature",
            "geometry": {
                "type": "LineString",
                "coordinates": coordinates
            },
            "properties": {
                "id": filename,
                "trailName": trail_name,
                "trailDescription": description,
                "color": color,
                "isDotted": is_dotted
            }
        }
        features.append(feature)
    
    return {
        "type": "FeatureCollection",
        "features": features
    }


def generate_all_markers_geojson(trail_data, distance_cache):
    """Generate GeoJSON FeatureCollection with all trail markers."""
    features = []
    
    for filename, data in trail_data.items():
        trail_name = data["name"]
        
        for marker in data["markers"]:
            feature = {
                "type": "Feature",
                "geometry": {
                    "type": "Point",
                    "coordinates": [marker["longitude"], marker["latitude"]]
                },
                "properties": {
                    "id": str(marker["latitude"] + marker["longitude"]).split('.')[1][-6:],
                    "trailName": trail_name,
                    "iconType": marker["symbol"]
                }
            }
            features.append(feature)
    
    return {
        "type": "FeatureCollection",
        "features": features
    }


def write_json_file(data, filename):
    """Write JSON data to file."""
    out_path = os.path.join(json_output_dir, filename)
    with open(out_path, "w") as outfile:
        json.dump(data, outfile)
    print(f"Wrote {filename} ({len(data.get('features', []))} features)")


# Ensure output directory exists
os.makedirs(json_output_dir, exist_ok=True)

# Load GPX File
gpx_file = open(gpx_filepath, "r", encoding='utf-8-sig')  # utf-8-sig handles BOM
print("Loading GPX file...")
gpx = gpxpy.parse(gpx_file)

# Load distance cache
use_cache = True
if use_cache:
    try:
        distance_cache = json.load(open(distance_cache_file_path, 'r'))
    except (IOError, ValueError):
        print(f"Distance cache not found, creating new cache")
        distance_cache = {}
else:
    distance_cache = {}


# Parse GPX File
print("\n### PARSING TRAILS ###")
trail_data = {}
for track in gpx.tracks:
    base_name = track.name.split("(")[0]
    name, color = base_name.split("-")
    filename = stripped_name(name, True)
    color = color_mapping[color.strip().lower()]

    trail_data[filename] = {
        "name": name.strip(),
        "color": color,
        "segment": track.segments[0],
        "markers": []
    }
    print(f"  {name.strip()} ({color})")


print("\n### PARSING MARKERS ###")
for waypoint in gpx.waypoints:
    name = waypoint.name.split('(')[0]
    filename = stripped_name(name, True)
    symbol = waypoint.symbol.split(',')[0]

    if filename in trail_data:
        trail_data[filename]["markers"].append({
            "symbol": symbol,
            "latitude": waypoint.latitude,
            "longitude": waypoint.longitude
        })
        print(f"  {name.strip()} - {symbol}")
    else:
        print(f"  [WARN] Trail not found for marker: {name}")


# Generate consolidated GeoJSON files
print("\n### GENERATING GEOJSON ###")
all_trails = generate_all_trails_geojson(trail_data, distance_cache)
write_json_file(all_trails, "all_trails.json")

all_markers = generate_all_markers_geojson(trail_data, distance_cache)
write_json_file(all_markers, "all_markers.json")

print("\nDone!")
