import os
import glob
import shutil
import gpxpy
import json
from calculate_length import get_trail_data
from generate_coordinate_mapping import generate_coordinate_mapping
from code_templates import *

# Script reads a GPX file with all the trail and marker data. From this data it generates all the required code for React-native-maps
# Also generates all_markers.json for SymbolLayer-based marker rendering
# 1. Load GPX file
# 2. Parse data
# 3. Delete existing files
# 4. Create & write all JSON files
# 5. Create & write all code files

# REQUIRED DATA FORMATTING
# Markers - Use the correct symbol for the marker
#   The first marker will be used for the ref
#   The name must be the same as the trail - for multiple markers add a (#) to the end

# Trails - Set the name to be <Trail Name> - <Color>
#   It doesn't matter what color the trail is in basecamp


# Script Parameters
gpx_filepath = os.path.join(os.path.dirname(__file__), "Trails.gpx")
json_output_dir = os.path.join(os.path.dirname(__file__), "json")
code_output_dir = os.path.join(os.path.dirname(__file__), "..", "src", "components", "trails")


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

# Don't show trail distance for specifc trail
trail_description_blacklist = ["Bruce Trail", "Cross Country Ski Trail", "Cross Country Loop"]

# Create some trails as dotted lines
dotted_line_trails = ["Cross Country Ski Trail"]

# Cached trail distance
distance_cache_file_name = 'trail_distance_cache.json'
distance_cache_file_path = os.path.join(os.path.dirname(__file__), distance_cache_file_name)

# Utility functions
def stripped_name(name, include_nums = False):
    if include_nums:
        return ''.join(c for c in name if c.isalnum())
    else:
        return ''.join(c for c in name if c.isalpha())


def delete_dir(dir_path):
    files = glob.glob(os.path.join(dir_path, '*'))
    for file_path in files:
        try:
            if os.path.isfile(file_path) or os.path.islink(file_path):
                os.unlink(file_path)
            elif os.path.isdir(file_path):
                shutil.rmtree(file_path)
        except Exception as e:
            print('Failed to delete %s. Reason: %s' % (file_path, e))


def write_segment_to_json_file(segment, filename):
    # Creat object to write to json file
    output = []
    for point in segment.points:
        point = {
            'latitude': point.latitude,
            'longitude': point.longitude
        }
        output.append(point)

    # Create output txt file
    outPath = os.path.join(json_output_dir, filename + ".json")
    with open(outPath, "w") as outfile:
        json.dump(output, outfile, indent=4)
        print("Wrote json file to {}".format(outPath))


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

        trail_description = "{distance}  -  {elv_gain}\\u2191 {elv_descent}\\u2193".format(distance=distance, elv_gain=elv_gain, elv_descent=elv_descent)

        return trail_description


def generate_all_markers_geojson(trail_data, distance_cache, trail_description_blacklist):
    """Generate GeoJSON FeatureCollection with all trail markers for SymbolLayer rendering."""
    features = []
    
    for filename, data in trail_data.items():
        trail_name = data["name"]
        
        # Get description
        if trail_name not in trail_description_blacklist and trail_name in distance_cache:
            distance = distance_cache.get(trail_name, {}).get("distance", "")
            elv_gain = distance_cache.get(trail_name, {}).get("elv_gain", "")
            elv_descent = distance_cache.get(trail_name, {}).get("elv_descent", "")
            description = generate_trail_description(trail_name, distance, elv_gain, elv_descent)
        else:
            description = ""
        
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
                    "trailDescription": description,
                    "iconType": marker["symbol"]
                }
            }
            features.append(feature)
    
    return {
        "type": "FeatureCollection",
        "features": features
    }


def generate_all_trails_geojson(trail_data, distance_cache, trail_description_blacklist):
    """Generate GeoJSON FeatureCollection with all trails as LineStrings for native tap detection."""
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


def write_all_trails_json(geojson):
    """Write the all_trails.json file."""
    out_path = os.path.join(json_output_dir, "all_trails.json")
    with open(out_path, "w") as outfile:
        json.dump(geojson, outfile)
        print(f"Wrote all trails GeoJSON to {out_path}")


def write_all_markers_json(geojson):
    """Write the all_markers.json file."""
    out_path = os.path.join(json_output_dir, "all_markers.json")
    with open(out_path, "w") as outfile:
        json.dump(geojson, outfile, indent=2)
        print(f"Wrote all markers GeoJSON to {out_path}")


def generate_markers(data):
    """Generate markers for a trail - now deprecated as markers come from SymbolLayer."""
    # Markers are now rendered via SymbolLayer from all_markers.json
    # This function is kept for backwards compatibility but returns empty string
    return ''


def generate_trail(data):
    trail_name = data["name"]
    print("Generating trail for " + trail_name)
    filename = stripped_name(trail_name, True)

    # For Mapbox, lineDasharray needs to be in the style object
    line_dash_array = ""
    if "cross country" in trail_name.lower():
        line_dash_array = "lineDasharray: [3, 3],"

    return line_template.substitute(
        id=filename,
        color=data["color"],
        lineDashArray=line_dash_array
        )
    

def create_trail_code(data, filename):
    # All trails now use the simple trail template (markers are rendered via SymbolLayer)
    return trail_template.substitute(
        trail=generate_trail(data),
        filename=filename
    )


def write_code_to_file(code, filename):
    outPath = os.path.join(code_output_dir, filename + ".js")
    with open(outPath, "w") as outfile:
        outfile.write(code)
        print("Wrote code file to {}".format(outPath))


# Load GPX File
gpx_file = open(gpx_filepath, "r", encoding='utf-8-sig')  # utf-8-sig automatically handles BOM
print("Loading GPX file with UTF-8 BOM handling")
gpx = gpxpy.parse(gpx_file)

# Load distance cache
use_cache = True
if use_cache:
    try:
        distance_cache = json.load(open(distance_cache_file_path, 'r'))
    except (IOError, ValueError):
        print(f"Elevation cache file could not be found at: {distance_cache_file_path}")
        distance_cache = {}
else:
    distance_cache = {}



# Parse GPX File, adding all data to nested dictionaries
# Add trail data, using trail name as the key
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
    print(f"Added trail {filename} ({name.strip()}) - color: {color}")


# Add marker data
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
        print(
            f"Added marker to {filename} ({waypoint.name}) - symbol: {symbol}")
    else:
        print("Trail not found for marker: {} ({})".format(name, waypoint.name))


# Delete contents of current directories
print("\nDeleting all files in json dir: " + json_output_dir)
delete_dir(os.path.join(json_output_dir))
print("Deleting all files in code dir: " + code_output_dir)
delete_dir(os.path.join(code_output_dir))


# Create new files
print("\nCreating new files")
all_imports = []
all_components = []
for filename, values in trail_data.items():
    write_segment_to_json_file(values["segment"], filename)

    code = create_trail_code(values, filename)
    write_code_to_file(code, filename)

    all_imports.append(
        all_trails_import_template.substitute(filename=filename))
    all_components.append(
        all_trails_component_template.substitute(filename=filename))


# Create AllTrails.js file
code = all_trails_template.substitute(
    imports=''.join(all_imports),
    components=''.join(all_components)
)
write_code_to_file(code, "AllTrails")

# Generate all_markers.json for SymbolLayer rendering
print("\n### GENERATING ALL MARKERS GEOJSON ###")
all_markers_geojson = generate_all_markers_geojson(trail_data, distance_cache, trail_description_blacklist)
write_all_markers_json(all_markers_geojson)
print(f"Total markers: {len(all_markers_geojson['features'])}")

# Generate all_trails.json for consolidated trail layer with native tap detection
print("\n### GENERATING ALL TRAILS GEOJSON ###")
all_trails_geojson = generate_all_trails_geojson(trail_data, distance_cache, trail_description_blacklist)
write_all_trails_json(all_trails_geojson)
print(f"Total trails: {len(all_trails_geojson['features'])}")

# Generate coordinate mapping
generate_coordinate_mapping(distance_cache, trail_description_blacklist)