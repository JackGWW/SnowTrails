"""One-shot migration: legacy Trails.gpx (Garmin export with name-encoded color
and shape-in-sym hacks) -> Trails.v1.gpx using the snowtrails st: schema.

Reads:  data/Trails.gpx
Writes: data/Trails.v1.gpx (does not touch the original)

Run with:  python data/migrate_gpx_to_v1.py
"""

import os
import re
import sys
from xml.etree import ElementTree as ET
from xml.dom import minidom

import gpxpy

# Garmin DisplayColor -> hex (carried over from generate_trail_code.py)
COLOR_HEX = {
    "green": "#388E3C",
    "blue": "#2962FF",
    "red": "#D50000",
    "orange": "#FF9100",
    "yellow": "#FFEA00",
    "magenta": "#FF00FF",
    "pink": "#FF00FF",
    "black": "#212121",
    "grey": "#989898",
    "dark grey": "#696969",
    "light blue": "#0CE1F1",
    "purple": "#9400D3",
}

# Legacy hardcoded behavior we are encoding into the GPX going forward.
DOTTED = {"Cross Country Ski Trail"}
NO_DISTANCE = {"Bruce Trail", "Cross Country Ski Trail", "Cross Country Loop"}

VALID_SYMBOLS = {"Circle", "Square", "Diamond"}

GPX_NS = "http://www.topografix.com/GPX/1/1"
ST_NS = "https://snowtrails.app/gpx/v1"

ET.register_namespace("", GPX_NS)
ET.register_namespace("st", ST_NS)


def slugify(name):
    s = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")
    return s or "trail"


def fuzzy_key(name):
    """Match the legacy alphanumeric-only, case-insensitive matching rule."""
    return re.sub(r"[^a-z0-9]", "", name.lower())


def parse_legacy_track_name(track_name):
    """'Across Craigleith - Black' or 'Foo - dark grey (2)' -> ('Across Craigleith', 'black')."""
    base = track_name.split("(")[0].strip()
    if "-" not in base:
        raise ValueError(f"track name has no color separator: {track_name!r}")
    name, color = base.rsplit("-", 1)
    return name.strip(), color.strip().lower()


def parse_legacy_waypoint(wpt):
    """Returns (trail_name, symbol). Defaults unknown symbols to Circle."""
    trail_name = wpt.name.split("(")[0].strip()
    raw_sym = (wpt.symbol or "").split(",")[0].strip()
    if raw_sym in VALID_SYMBOLS:
        symbol = raw_sym
    else:
        print(f"  [WARN] waypoint '{wpt.name}' has non-shape sym '{wpt.symbol}', defaulting to Circle")
        symbol = "Circle"
    return trail_name, symbol


def build_v1_gpx(legacy_gpx):
    # Build trails first so we can map name -> id for waypoints.
    fuzzy_to_id = {}
    used_slugs = set()
    trails = []

    for track in legacy_gpx.tracks:
        name, color_word = parse_legacy_track_name(track.name)
        if color_word not in COLOR_HEX:
            raise ValueError(f"unknown color '{color_word}' on track {track.name!r}")
        slug = slugify(name)
        n = 1
        while slug in used_slugs:
            n += 1
            slug = f"{slugify(name)}-{n}"
        used_slugs.add(slug)
        fuzzy_to_id[fuzzy_key(name)] = slug
        trails.append({
            "id": slug,
            "name": name,
            "color": COLOR_HEX[color_word],
            "style": "dotted" if name in DOTTED else "solid",
            "showDistance": name not in NO_DISTANCE,
            "points": [(p.latitude, p.longitude) for seg in track.segments for p in seg.points],
        })

    waypoints = []
    orphaned = []
    for wpt in legacy_gpx.waypoints:
        trail_name, symbol = parse_legacy_waypoint(wpt)
        trail_id = fuzzy_to_id.get(fuzzy_key(trail_name))
        if not trail_id:
            orphaned.append((wpt.name, trail_name))
            continue
        waypoints.append({
            "lat": wpt.latitude,
            "lon": wpt.longitude,
            "symbol": symbol,
            "trailId": trail_id,
        })

    if orphaned:
        print("\n[WARN] orphaned waypoints (no matching trail name):")
        for raw, parsed in orphaned:
            print(f"  - {raw!r} -> looked up trail {parsed!r}")

    # Build the XML
    gpx = ET.Element(f"{{{GPX_NS}}}gpx", attrib={
        "version": "1.1",
        "creator": "snowtrails-migrate-v1",
    })

    for w in waypoints:
        wpt_el = ET.SubElement(gpx, f"{{{GPX_NS}}}wpt", attrib={
            "lat": repr(w["lat"]),
            "lon": repr(w["lon"]),
        })
        ET.SubElement(wpt_el, f"{{{GPX_NS}}}sym").text = w["symbol"]
        ext = ET.SubElement(wpt_el, f"{{{GPX_NS}}}extensions")
        ET.SubElement(ext, f"{{{ST_NS}}}trailId").text = w["trailId"]

    for t in trails:
        trk = ET.SubElement(gpx, f"{{{GPX_NS}}}trk")
        ET.SubElement(trk, f"{{{GPX_NS}}}name").text = t["name"]
        ext = ET.SubElement(trk, f"{{{GPX_NS}}}extensions")
        ET.SubElement(ext, f"{{{ST_NS}}}id").text = t["id"]
        ET.SubElement(ext, f"{{{ST_NS}}}color").text = t["color"]
        ET.SubElement(ext, f"{{{ST_NS}}}style").text = t["style"]
        ET.SubElement(ext, f"{{{ST_NS}}}showDistance").text = "true" if t["showDistance"] else "false"
        seg = ET.SubElement(trk, f"{{{GPX_NS}}}trkseg")
        for lat, lon in t["points"]:
            ET.SubElement(seg, f"{{{GPX_NS}}}trkpt", attrib={
                "lat": repr(lat),
                "lon": repr(lon),
            })

    return gpx, trails, waypoints


def pretty_print(elem):
    raw = ET.tostring(elem, encoding="utf-8", xml_declaration=True)
    return minidom.parseString(raw).toprettyxml(indent="  ", encoding="utf-8")


def main():
    here = os.path.dirname(__file__)
    src = os.path.join(here, "Trails.gpx")
    dst = os.path.join(here, "Trails.v1.gpx")

    print(f"Reading {src}")
    with open(src, "r", encoding="utf-8-sig") as f:
        legacy = gpxpy.parse(f)

    print(f"Tracks: {len(legacy.tracks)}, Waypoints: {len(legacy.waypoints)}")
    root, trails, waypoints = build_v1_gpx(legacy)
    print(f"Migrated: {len(trails)} trails, {len(waypoints)} markers")

    out = pretty_print(root)
    with open(dst, "wb") as f:
        f.write(out)
    print(f"\nWrote {dst} ({os.path.getsize(dst)} bytes)")


if __name__ == "__main__":
    sys.exit(main())
