"""Distance and elevation figures for trails.

Heights come from the LiDAR grid that the app bundles (json/park_terrain.json), so a trail's figures
and a recording of the same trail are measured against the same ground. Nothing is cached or
downloaded: moving a trail in Trails.gpx is enough to change its figures.
"""

import json
import math
from pathlib import Path

from geopy import distance

TERRAIN_PATH = Path(__file__).with_name("json") / "park_terrain.json"

# Trails can have points 50 m apart or more, which would skip the dips and rises between them.
SAMPLE_SPACING_M = 5

# Rises and dips smaller than this are roughness in the terrain grid, not climbing. The tracking
# evals use the same value for true climb (REF in evals/tracking/reference.mjs).
MIN_CLIMB_M = 2

# Trails that rise less than this from one end to the other have no clear top and bottom. Nor do
# trails that first go well below where they start, or end well below their highest point.
HILL_M = 15
HILL_SHARE = 0.75


class Elevations:
    """Ground heights in metres. The decoding matches src/services/TerrainModel.ts."""

    DELTA_ZERO = 78
    BACKSLASH = 92  # skipped by the encoder

    def __init__(self, terrain_path=TERRAIN_PATH):
        self.grid = json.loads(Path(terrain_path).read_text())
        deltas = iter(self.grid["deltas"])
        self.heights = []
        for first in self.grid["firstColumn"]:
            row = [first]
            for _ in range(self.grid["cols"] - 1):
                code = ord(next(deltas))
                row.append(row[-1] + (code - 1 if code > self.BACKSLASH else code) - self.DELTA_ZERO)
            self.heights.append([step * self.grid["quantum"] for step in row])

    def at(self, lat, lon):
        y = (lat - self.grid["south"]) / self.grid["latStep"]
        x = (lon - self.grid["west"]) / self.grid["lonStep"]
        row, col = math.floor(y), math.floor(x)
        if not (0 <= row < self.grid["rows"] - 1 and 0 <= col < self.grid["cols"] - 1):
            raise ValueError(
                f"{lat},{lon} is outside the terrain grid. Extend BOUNDS in "
                "evals/tracking/build_terrain.mjs and rebuild park_terrain.json."
            )
        v, u = y - row, x - col
        near, far = self.heights[row], self.heights[row + 1]
        lower = near[col] * (1 - u) + near[col + 1] * u
        upper = far[col] * (1 - u) + far[col + 1] * u
        return lower * (1 - v) + upper * v

    def for_points(self, points):
        """Return the elevation of each (lat, lon) in metres."""
        return [self.at(lat, lon) for lat, lon in points]


def densify(points, spacing=SAMPLE_SPACING_M):
    """Add points along the line so that no two neighbours are more than `spacing` metres apart."""
    dense = points[:1]
    for (lat1, lon1), (lat2, lon2) in zip(points, points[1:]):
        steps = max(1, math.ceil(distance.distance((lat1, lon1), (lat2, lon2)).m / spacing))
        dense += [
            (lat1 + (lat2 - lat1) * i / steps, lon1 + (lon2 - lon1) * i / steps)
            for i in range(1, steps)
        ]
        dense.append((lat2, lon2))
    return dense


def total_climb(elevations, min_climb=MIN_CLIMB_M):
    """Add up the climbs, ignoring any rise or dip smaller than `min_climb` metres."""
    total = 0
    low = high = elevations[0]
    climbing = False
    for height in elevations:
        if climbing:
            high = max(high, height)
            if high - height >= min_climb:
                total += high - low
                low = height
                climbing = False
        else:
            low = min(low, height)
            if height - low >= min_climb:
                high = height
                climbing = True
    return total + (high - low if climbing else 0)


def trail_stats(points, elevations):
    """Return the length along the ground, total climb and total descent, all in metres.

    `points` should come from densify(), so that `elevations` follow the ground between them.
    """
    length = sum(
        math.hypot(distance.distance(start, end).m, end_elevation - start_elevation)
        for start, end, start_elevation, end_elevation in zip(
            points, points[1:], elevations, elevations[1:]
        )
    )
    return {
        "distance": length,
        "gain": total_climb(elevations),
        "descent": total_climb(elevations[::-1]),
    }


def is_hill(elevations):
    """Whether a trail, going up the hill, has a clear top and bottom."""
    rise = elevations[-1] - elevations[0]
    return rise > HILL_M and rise >= HILL_SHARE * (max(elevations) - min(elevations))


def resample(points, values, count):
    """Return `count` (point, value) pairs spaced evenly along the ground, ends included."""
    distances = [0]
    for start, end in zip(points, points[1:]):
        distances.append(distances[-1] + distance.distance(start, end).m)

    def lerp(a, b, t):
        return a + (b - a) * t

    samples = []
    i = 0
    for n in range(count):
        target = distances[-1] * n / (count - 1)
        while i < len(points) - 2 and distances[i + 1] < target:
            i += 1
        step = distances[i + 1] - distances[i]
        t = min(1, (target - distances[i]) / step) if step else 0
        point = tuple(lerp(a, b, t) for a, b in zip(points[i], points[i + 1]))
        samples.append((point, lerp(values[i], values[i + 1], t)))
    return samples


def smooth(points, reach):
    """Average each point with up to `reach` neighbours on each side. The ends stay in place."""
    smoothed = []
    for i in range(len(points)):
        k = min(reach, i, len(points) - 1 - i)
        window = points[i - k : i + k + 1]
        smoothed.append(tuple(sum(axis) / len(window) for axis in zip(*window)))
    return smoothed
