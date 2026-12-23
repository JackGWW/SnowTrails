"""Finds the steep parts of a trail from the ground heights along it.

This says nothing about bluff edges, footing or stream crossings.
"""

import math

from trail_stats import resample, trail_stats

# Percent grades.
# On trails that people had rated, the steepest ground near an easy mark was typically about 6%,
# near a moderate mark 24% and near a difficult one 36%.
STEEP = 25
VERY_STEEP = 35

STEP_M = 5
# Grades are measured over this distance, so that one bump or a slightly misplaced line isn't steep.
WINDOW_M = 30
# Steep parts closer together than this are one section, and shorter ones are left out.
MAX_GAP_M = 25
MIN_LENGTH_M = 20

CHEVRON_SPACING_M = 15
# How far each way to look for the trail's direction, so that a chevron ignores small wiggles.
DIRECTION_REACH_M = 15


def steep_sections(points, heights):
    """Return the steep sections of a line, in order, from points and heights along it.

    `start` and `end` are fractions of the line's length. `isDrop` is whether the ground falls from
    start to end. `path` always leads uphill.
    """
    length = trail_stats(points, [0] * len(points))["distance"]
    if length < MIN_LENGTH_M:
        return []
    count = max(2, round(length / STEP_M) + 1)
    step = length / (count - 1)
    samples = resample(points, heights, count)
    reach = max(1, round(WINDOW_M / 2 / step))

    grades = []
    for i in range(count):
        # Near the ends the window moves inwards instead of shrinking.
        a = max(0, min(i - reach, count - 1 - 2 * reach))
        b = min(count - 1, a + 2 * reach)
        grades.append((samples[b][1] - samples[a][1]) / ((b - a) * step) * 100)

    # In whole steps, because a step is only roughly STEP_M long.
    max_gap, min_length = round(MAX_GAP_M / step), round(MIN_LENGTH_M / step)
    runs = []
    for i, grade in enumerate(grades):
        if abs(grade) < STEEP:
            continue
        if runs and i - runs[-1][1] <= max_gap and grade * grades[runs[-1][1]] > 0:
            runs[-1][1] = i
        else:
            runs.append([i, i])

    sections = []
    for a, b in runs:
        if b - a < min_length:
            continue
        path = [point for point, _ in samples[a : b + 1]]
        grade = round(max(abs(g) for g in grades[a : b + 1]))
        sections.append({
            "start": a / (count - 1),
            "end": b / (count - 1),
            "length": (b - a) * step,
            "grade": grade,
            "isVerySteep": grade >= VERY_STEEP,
            "isDrop": grades[a] < 0,
            "path": path[::-1] if grades[a] < 0 else path,
        })
    return sections


def bearing(start, end):
    """Compass direction in degrees between two nearby (lat, lon) points."""
    east = (end[1] - start[1]) * math.cos(math.radians(start[0]))
    return math.degrees(math.atan2(east, end[0] - start[0])) % 360


def chevrons(section):
    """Return evenly spaced (point, uphill bearing, rank) marks for a section.

    Rank 0 is the one in the middle. The others fit in as the map is zoomed in: first every fourth
    (rank 1), then every second (2), then all of them (3).
    """
    path = section["path"]
    half = round((section["length"] / CHEVRON_SPACING_M - 1) / 2)
    # An odd number, so that one is in the middle. Each has the same space on both sides.
    count = 2 * max(0, half) + 1
    samples = [point for point, _ in resample(path, [0] * len(path), 2 * count + 1)]
    reach = max(1, round(DIRECTION_REACH_M / (section["length"] / (2 * count))))
    marks = []
    for n in range(count):
        i = 2 * n + 1
        from_middle = abs(n - count // 2)
        rank = 0 if from_middle == 0 else 1 if from_middle % 4 == 0 else 2 if from_middle % 2 == 0 else 3
        start, end = samples[max(0, i - reach)], samples[min(2 * count, i + reach)]
        marks.append((samples[i], bearing(start, end), rank))
    return marks
