"""Joins the trails up into a network of stretches between junctions, for finding a way through them.

Trails.gpx only has separate lines. Where one ends beside another, or two cross, there is a junction.
Each stretch says how long it takes to walk in either direction and where it is steep.
"""

import heapq
import itertools
import math

from trail_stats import SAMPLE_SPACING_M, densify, total_climb

# A trail that ends this close to another one joins it.
JOIN_M = 14
# Two trails this close together meet, even if neither ends there.
CROSSING_M = 4
# Trails that stay that close for this long share a path for a while.
SHARED_M = 40
# Junctions closer together than this are one.
MERGE_M = 9
# A crossing this close to a junction that both trails already have is that junction.
NEAR_JUNCTION_M = 30

# How fast people walk by the grade in percent: the median of 7,687 one-minute samples from recordings.
GRADES = [-35, -20, -11.5, -5.5, 0, 5.5, 11.5, 20, 32]
KMH = [2.72, 3.59, 4.06, 4.18, 4.19, 3.65, 3.26, 2.77, 2.08]
# The rest of the time, they stand still.
MOVING_SHARE = 0.87
# People who record their hikes are faster than most, and some of them run. With this much more time,
# three in four of the recorded hikes that weren't runs were done in time, and the estimates are like
# those for winter hikers at Massif du Sud in Quebec, which has trails with similar climbs.
CASUAL_FACTOR = 1.2
# Grades are measured this much further each way, so that one bump doesn't count.
GRADE_REACH_M = 12

HEIGHT_SPACING_M = 10
# How far a drawn line may stray from the trail.
SIMPLIFY_M = 1
MIN_STEEP_M = 5

METERS_PER_DEGREE = 111195


class Plane:
    """Points in metres, near enough flat over a few kilometres."""

    def __init__(self, lat):
        self.lon_scale = METERS_PER_DEGREE * math.cos(math.radians(lat))

    def to_meters(self, point):
        return point[1] * self.lon_scale, point[0] * METERS_PER_DEGREE

    def to_lat_lon(self, point):
        return point[1] / METERS_PER_DEGREE, point[0] / self.lon_scale


def interpolate(x, xs, ys):
    if x <= xs[0]:
        return ys[0]
    for (x1, y1), (x2, y2) in itertools.pairwise(zip(xs, ys)):
        if x <= x2:
            return y1 + (y2 - y1) * (x - x1) / (x2 - x1) if x2 > x1 else y2
    return ys[-1]


def densify_meters(points):
    dense = points[:1]
    for a, b in itertools.pairwise(points):
        steps = max(1, math.ceil(math.dist(a, b) / SAMPLE_SPACING_M))
        dense += [tuple(p + (r - p) * i / steps for p, r in zip(a, b)) for i in range(1, steps + 1)]
    return dense


def distances_along(points):
    return [0, *itertools.accumulate(math.dist(a, b) for a, b in itertools.pairwise(points))]


def walking_seconds(distances, heights):
    """How long a stretch takes a casual walker from its first point to its last, with the usual stops."""
    end = distances[-1]
    total = 0
    for a, b in itertools.pairwise(distances):
        low, high = max(0, a - GRADE_REACH_M), min(end, b + GRADE_REACH_M)
        rise = interpolate(high, distances, heights) - interpolate(low, distances, heights)
        grade = rise / max(high - low, 1) * 100
        total += (b - a) / (interpolate(grade, GRADES, KMH) / 3.6)
    return total / MOVING_SHARE * CASUAL_FACTOR


def simplify(points, tolerance=SIMPLIFY_M):
    """Leave out points that hardly change the line (Ramer-Douglas-Peucker)."""
    if len(points) < 3:
        return points
    (x1, y1), (x2, y2) = points[0], points[-1]
    length = math.dist(points[0], points[-1])

    def offset(point):
        if length < 1e-6:
            return math.dist(points[0], point)
        return abs((x2 - x1) * (point[1] - y1) - (y2 - y1) * (point[0] - x1)) / length

    furthest = max(range(1, len(points) - 1), key=lambda i: offset(points[i]))
    if offset(points[furthest]) <= tolerance:
        return [points[0], points[-1]]
    return simplify(points[: furthest + 1], tolerance)[:-1] + simplify(points[furthest:], tolerance)


class Line:
    """A trail in metres, quick to search for what is near a place."""

    def __init__(self, points):
        self.points = points
        self.along = distances_along(points)
        self.last = len(points) - 1
        self.cells = {}
        for i, point in enumerate(points):
            self.cells.setdefault(self.cell(point), []).append(i)

    @staticmethod
    def cell(point):
        return math.floor(point[0] / JOIN_M), math.floor(point[1] / JOIN_M)

    def nearest(self, point, reach):
        """The nearest (distance, index) within `reach` metres, which is at most JOIN_M. Or None."""
        x, y = self.cell(point)
        found = [
            (math.dist(point, self.points[i]), i)
            for dx, dy in itertools.product((-1, 0, 1), repeat=2)
            for i in self.cells.get((x + dx, y + dy), ())
        ]
        best = min(found, default=None)
        return best if best and best[0] <= reach else None


def find_meetings(lines):
    """Return pairs of (trail, index) that are one place."""
    meetings = []
    for (name, line), (other, other_line) in itertools.permutations(lines.items(), 2):
        for end in (0, line.last):
            if found := other_line.nearest(line.points[end], JOIN_M):
                meetings.append(((name, end), (other, found[1])))

    cuts = {name: {0, line.last} for name, line in lines.items()}
    for name, i in itertools.chain(*meetings):
        cuts[name].add(i)

    def is_near_junction(name, index):
        along = lines[name].along
        return any(abs(along[index] - along[cut]) < NEAR_JUNCTION_M for cut in cuts[name])

    crossings = []
    for (a, line), (b, other_line) in itertools.combinations(lines.items(), 2):
        close = {
            i: found
            for i, point in enumerate(line.points)
            if (found := other_line.nearest(point, CROSSING_M))
        }
        runs = []
        for i in close:
            if runs and line.along[i] - line.along[runs[-1][-1]] <= NEAR_JUNCTION_M:
                runs[-1].append(i)
            else:
                runs.append([i])
        for run in runs:
            is_shared = line.along[run[-1]] - line.along[run[0]] >= SHARED_M
            for i in (run[0], run[-1]) if is_shared else [min(run, key=close.get)]:
                j = close[i][1]
                if not (is_near_junction(a, i) and is_near_junction(b, j)):
                    crossings.append(((a, i), (b, j)))
    return meetings + crossings


def is_same_path(points, others):
    """Whether two stretches between the same junctions are really one."""
    line = Line(densify_meters(others))
    middle = points[len(points) // 4 : len(points) - len(points) // 4]
    return all(line.nearest(point, JOIN_M) for point in middle)


def find_junctions(lines, meetings):
    """Return the junction number of every (trail, index) where a trail is cut, and where each is."""
    cuts = sorted(
        {cut for pair in meetings for cut in pair}
        | {(name, i) for name, line in lines.items() for i in (0, line.last)}
    )
    group = {cut: cut for cut in cuts}

    def root(cut):
        while group[cut] != cut:
            cut = group[cut]
        return cut

    close = [
        (a, b)
        for a, b in itertools.combinations(cuts, 2)
        if math.dist(lines[a[0]].points[a[1]], lines[b[0]].points[b[1]]) <= MERGE_M
    ]
    for a, b in [*meetings, *close]:
        group[root(a)] = root(b)

    members = {}
    for cut in cuts:
        members.setdefault(root(cut), []).append(cut)
    junctions, positions = {}, []
    for number, together in enumerate(members.values()):
        points = [lines[name].points[i] for name, i in together]
        positions.append(tuple(sum(axis) / len(points) for axis in zip(*points)))
        junctions.update({cut: number for cut in together})
    return junctions, positions


def clip_steep(sections, line_length, start, end):
    """The steep parts between two distances along a trail, in metres from the first."""
    clipped = []
    for section in sections:
        a = max(section["start"] * line_length, start) - start
        b = min(section["end"] * line_length, end) - start
        if b - a >= MIN_STEEP_M:
            clipped.append([round(a), round(b), int(section["isVerySteep"]), int(section["isDrop"])])
    return clipped


def make_stretch(trail_id, start, end, points, heights, steep):
    """One stretch, from the `start` junction to the `end` one. `points` are in metres."""
    distances = distances_along(points)
    count = max(1, round(distances[-1] / HEIGHT_SPACING_M))
    return {
        # More than one where trails share a path.
        "trailIds": [trail_id] if trail_id else [],
        "from": start,
        "to": end,
        "length": distances[-1],
        "seconds": [
            walking_seconds(distances, heights),
            walking_seconds([distances[-1] - d for d in reversed(distances)], heights[::-1]),
        ],
        "steep": steep,
        "heights": [interpolate(distances[-1] * i / count, distances, heights) for i in range(count + 1)],
        "points": points,
    }


class Network:
    def __init__(self, trails, paths, elevations):
        """`paths` are (from, to) pairs of (lat, lon) that people walk but Trails.gpx doesn't have."""
        self.plane = Plane(trails[0]["points"][0][0])
        lines = {t["id"]: Line([self.plane.to_meters(p) for p in t["points"]]) for t in trails}
        junctions, self.junctions = find_junctions(lines, find_meetings(lines))

        self.stretches = []
        for trail in trails:
            line = lines[trail["id"]]
            cuts = sorted(i for name, i in junctions if name == trail["id"])
            for a, b in itertools.pairwise(cuts):
                start, end = junctions[trail["id"], a], junctions[trail["id"], b]
                # Two cuts at the same junction, rather than a loop from it.
                if start == end and line.along[b] - line.along[a] < SHARED_M:
                    continue
                points = [self.junctions[start], *line.points[a + 1 : b], self.junctions[end]]
                same = next((
                    s for s in self.stretches
                    if {s["from"], s["to"]} == {start, end} and is_same_path(points, s["points"])
                ), None)
                if same:
                    same["trailIds"].append(trail["id"])
                    continue
                self.stretches.append(make_stretch(
                    trail["id"], start, end, points, trail["heights"][a : b + 1],
                    clip_steep(trail["steepSections"], line.along[-1], line.along[a], line.along[b]),
                ))
        for path in paths:
            start, end = (self.junction_at(point) for point in path)
            ends = [self.plane.to_lat_lon(self.junctions[j]) for j in (start, end)]
            points = densify(ends)
            self.stretches.append(make_stretch(
                None, start, end, [self.plane.to_meters(p) for p in points], elevations.for_points(points), []
            ))

        self.exits = [[] for _ in self.junctions]
        for number, stretch in enumerate(self.stretches):
            self.exits[stretch["from"]].append(((number, 1), stretch["to"]))
            self.exits[stretch["to"]].append(((number, -1), stretch["from"]))

    def junction_at(self, point):
        place = self.plane.to_meters(point)
        return min(range(len(self.junctions)), key=lambda i: math.dist(self.junctions[i], place))

    def seconds(self, step):
        number, direction = step
        return self.stretches[number]["seconds"][0 if direction > 0 else 1]

    def follow(self, start, trail_ids, end):
        """The quickest walk that uses the given trails in that order, and little else."""
        # Every place is (junction, how many of the trails have been reached).
        queue = [(0, 0, (start, 0))]
        best, previous, order = {(start, 0): 0}, {}, itertools.count(1)
        goal = (end, len(trail_ids))
        while queue:
            cost, _, place = heapq.heappop(queue)
            if place == goal:
                break
            if cost > best[place]:
                continue
            junction, reached = place
            for step, other_end in self.exits[junction]:
                here = self.stretches[step[0]]["trailIds"]
                options = [(reached, 30)]
                if reached < len(trail_ids) and trail_ids[reached] in here:
                    options.append((reached + 1, 1))
                if reached > 0 and trail_ids[reached - 1] in here:
                    options.append((reached, 1))
                for new_reached, factor in options:
                    new_place = (other_end, new_reached)
                    new_cost = cost + self.seconds(step) * factor
                    if new_cost < best.get(new_place, math.inf):
                        best[new_place] = new_cost
                        previous[new_place] = (place, step)
                        heapq.heappush(queue, (new_cost, next(order), new_place))
        if goal not in previous:
            raise ValueError(f"no walk along {trail_ids}")
        steps, place = [], goal
        while place in previous and not (place == (start, 0) and steps):
            place, step = previous[place]
            steps.insert(0, step)
        return without_spurs(steps, self.stretches)

    def heights_along(self, steps):
        heights = []
        for number, direction in steps:
            heights += self.stretches[number]["heights"][::direction][1 if heights else 0 :]
        return heights

    def climb(self, steps):
        return total_climb(self.heights_along(steps))


def without_spurs(steps, stretches):
    """Leaves out going down a stretch and straight back again."""
    kept = []
    for number, direction in steps:
        is_loop = stretches[number]["from"] == stretches[number]["to"]
        if kept and kept[-1] == (number, -direction) and not is_loop:
            kept.pop()
        else:
            kept.append((number, direction))
    return kept
