"""Distance and elevation figures for trails.

Elevations come from the Canadian Digital Elevation Model and are kept in elevation_cache.json, so
only new or moved trails need a network connection. Values cached before 2026 came from Bing Maps,
which has since closed.
"""

import json
import math
from pathlib import Path

import requests
from geopy import distance

ELEVATION_CACHE_PATH = Path(__file__).with_name("elevation_cache.json")
ELEVATION_URL = "https://geogratis.gc.ca/services/elevation/cdem/altitude"


def fetch_elevation(lat, lon):
    response = requests.get(ELEVATION_URL, params={"lat": lat, "lon": lon}, timeout=15)
    response.raise_for_status()
    altitude = response.json()["altitude"]
    if altitude is None:
        raise ValueError(f"No elevation available at {lat},{lon}")
    return altitude


class Elevations:
    def __init__(self, cache_path=ELEVATION_CACHE_PATH, fetch=fetch_elevation):
        self.cache_path = Path(cache_path)
        self.fetch = fetch
        self.cache = json.loads(self.cache_path.read_text()) if self.cache_path.exists() else {}

    def for_points(self, points):
        """Return the elevation of each (lat, lon) in metres."""
        keys = [f"{lat},{lon}" for lat, lon in points]
        if any(key not in self.cache for key in keys):
            # Replace the whole trail. Sources can disagree by several metres, so mixing them
            # along one trail would show up as climbs that aren't there.
            fetched = {key: self.fetch(*point) for key, point in zip(keys, points)}
            self.cache.update(fetched)
            self.cache_path.write_text(json.dumps(self.cache))
        return [self.cache[key] for key in keys]


def trail_stats(points, elevations):
    """Return the length along the ground, total climb and total descent, all in metres."""
    length = gain = descent = 0
    steps = zip(points, points[1:], elevations, elevations[1:])
    for start, end, start_elevation, end_elevation in steps:
        climb = end_elevation - start_elevation
        length += math.hypot(distance.distance(start, end).m, climb)
        gain += max(climb, 0)
        descent += max(-climb, 0)
    return {"distance": length, "gain": gain, "descent": descent}


def describe(stats):
    """Format stats for the trail's callout in the app, for example "1.2km  -  40m↑ 12m↓"."""
    length = stats["distance"]
    length_text = f"{round(length / 1000, 2)}km" if length > 1000 else f"{round(length)}m"
    return f"{length_text}  -  {round(stats['gain'])}m↑ {round(stats['descent'])}m↓"
