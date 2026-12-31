"""The suggested routes on the Routes tab, from routes.json.

They are picked and written about by hand, as the trails to follow in order. Only what can be
measured is worked out here. `places` are where routes start and where "Way back" goes. `paths`
are ways that people walk but Trails.gpx doesn't have: The Link stops short of the clubhouse.

A description is a line or two of fun, like the ones on the trail cards, and not a summary: the
sheet already shows the climb, the time and the trails. They don't give warnings either.
"""

import json
from pathlib import Path

from network import simplify

ROUTES_PATH = Path(__file__).with_name("routes.json")


def load_routes():
    return json.loads(ROUTES_PATH.read_text(encoding="utf-8"))


def find_steps(network, route, places):
    """The stretches of a route, in order, each with its direction."""
    start = network.junction_at(places[route["place"]]["at"])
    if "turnBackAt" not in route:
        return network.follow(start, route["trails"], start)
    way_out = network.follow(start, route["trails"], network.junction_at(route["turnBackAt"]))
    return way_out + [(number, -direction) for number, direction in reversed(way_out)]


def get_level(minutes, climb, steep, very_steep):
    """How hard a route is, from its length in minutes and the rest in metres.

    With this limit on steep ground, the only part of an easier route that the paper map marks as
    difficult is the Bruce Trail down to River Route, where just 25 m is steep.
    """
    if very_steep >= 180 or climb > 300 or minutes > 180:
        return "hard"
    if very_steep == 0 and steep <= 120 and climb <= 220 and minutes <= 108:
        return "easier"
    return "moderate"


def measure(network, steps):
    sections = [section for number, _ in steps for section in network.stretches[number]["steep"]]
    lengths = {very: sum(b - a for a, b, is_very, _ in sections if is_very == very) for very in (0, 1)}
    climb = network.climb(steps)
    minutes = sum(map(network.seconds, steps)) / 60
    return {
        "level": get_level(minutes, climb, lengths[0], lengths[1]),
        "climb": round(climb),
        "descent": round(network.climb([(number, -direction) for number, direction in reversed(steps)])),
    }


def build_routes(network, definition):
    places = {place["id"]: place for place in definition["places"]}
    built = []
    for route in definition["routes"]:
        steps = find_steps(network, route, places)
        used = {trail_id for number, _ in steps for trail_id in network.stretches[number]["trailIds"]}
        if missing := set(route["trails"]) - used:
            raise ValueError(f"{route['id']} never gets to {', '.join(sorted(missing))}")
        built.append({
            "id": route["id"],
            "name": route["name"],
            "placeId": route["place"],
            "description": route["description"],
            "isThereAndBack": "turnBackAt" in route,
            **measure(network, steps),
            "steps": [list(step) for step in steps],
        })
    return built


def stretch_json(network, stretch):
    line = [network.plane.to_lat_lon(point) for point in simplify(stretch["points"])]
    return {
        "trailIds": stretch["trailIds"],
        "from": stretch["from"],
        "to": stretch["to"],
        "length": round(stretch["length"]),
        "seconds": [round(seconds) for seconds in stretch["seconds"]],
        "steep": stretch["steep"],
        "heights": [round(height, 1) for height in stretch["heights"]],
        "coordinates": [[round(lon, 6), round(lat, 6)] for lat, lon in line],
    }


def network_json(network, definition):
    """What the app needs to draw routes and find ways through the trails."""
    return {
        "places": [
            {
                "id": place["id"],
                "name": place["name"],
                "isClubhouse": place["isClubhouse"],
                "junction": network.junction_at(place["at"]),
            }
            for place in definition["places"]
        ],
        "stretches": [stretch_json(network, stretch) for stretch in network.stretches],
        "routes": build_routes(network, definition),
    }
