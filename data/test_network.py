"""Run with: python -m unittest discover data"""

import unittest

from network import METERS_PER_DEGREE, Network, Plane, simplify, walking_seconds, without_spurs
from routes import find_steps, get_level, measure
from trail_stats import densify

PLANE = Plane(44.5)


def at(east, north):
    """A (lat, lon) that many metres from a fixed place."""
    return 44.5 + north / METERS_PER_DEGREE, east / PLANE.lon_scale - 80.35


def trail(trail_id, *corners, slope=0, steep=()):
    """A trail through (east, north) corners in metres. `slope` is the rise per metre north."""
    points = densify([at(*corner) for corner in corners])
    line = [PLANE.to_meters(point) for point in points]
    return {
        "id": trail_id,
        "points": points,
        "heights": [300 + slope * north for _, north in line],
        "steepSections": list(steep),
    }


def trails_of(network):
    return sorted("+".join(sorted(stretch["trailIds"])) for stretch in network.stretches)


class Junctions(unittest.TestCase):
    def test_a_trail_that_ends_near_another_cuts_it_in_two(self):
        network = Network([trail("long", (0, 0), (400, 0)), trail("side", (200, 10), (200, 300))], [], None)
        self.assertEqual(trails_of(network), ["long", "long", "side"])
        self.assertEqual(len(network.junctions), 4)

    def test_trails_that_cross_can_be_changed_between(self):
        network = Network([trail("a", (0, 0), (400, 0)), trail("b", (200, -200), (200, 200))], [], None)
        self.assertEqual(trails_of(network), ["a", "a", "b", "b"])
        self.assertEqual(max(map(len, network.exits)), 4)

    def test_trails_that_pass_at_a_distance_do_not_meet(self):
        network = Network([trail("a", (0, 0), (400, 0)), trail("b", (0, 30), (400, 30))], [], None)
        self.assertEqual((len(network.stretches), len(network.junctions)), (2, 4))

    def test_a_shared_path_is_one_stretch_with_both_names(self):
        network = Network([
            trail("a", (0, 0), (600, 0)),
            trail("b", (100, 200), (200, 2), (400, 2), (500, 200)),
        ], [], None)
        self.assertEqual(trails_of(network), ["a", "a", "a+b", "b", "b"])

    def test_a_loop_comes_back_to_its_own_junction(self):
        network = Network([
            trail("stem", (0, 0), (0, 200)),
            trail("loop", (0, 200), (100, 300), (0, 400), (-100, 300), (0, 200)),
        ], [], None)
        loop = next(s for s in network.stretches if s["trailIds"] == ["loop"])
        self.assertEqual(loop["from"], loop["to"])

    def test_paths_that_are_not_trails_join_up_too(self):
        class Flat:
            def for_points(self, points):
                return [300] * len(points)

        trails = [trail("a", (0, 0), (200, 0)), trail("b", (300, 0), (500, 0))]
        self.assertEqual(len(Network(trails, [], None).stretches), 2)
        network = Network(trails, [(at(200, 0), at(300, 0))], Flat())
        self.assertEqual(network.stretches[-1]["trailIds"], [])
        self.assertAlmostEqual(network.stretches[-1]["length"], 100, delta=1)

    def test_steep_parts_are_measured_from_the_start_of_their_stretch(self):
        steep = {"start": 0.4, "end": 0.75, "isVerySteep": True, "isDrop": False}
        network = Network([
            trail("hill", (0, 0), (0, 400), steep=[steep]), trail("side", (10, 200), (300, 200)),
        ], [], None)
        lower, upper = (s for s in network.stretches if s["trailIds"] == ["hill"])
        for stretch, expected in (lower, [160, 200]), (upper, [0, 100]):
            for measured, distance in zip(stretch["steep"][0], expected):
                self.assertAlmostEqual(measured, distance, delta=3)


class Walking(unittest.TestCase):
    def test_uphill_takes_longer_than_downhill(self):
        up = walking_seconds([0, 50, 100, 150, 200], [0, 12, 24, 36, 48])
        down = walking_seconds([0, 50, 100, 150, 200], [48, 36, 24, 12, 0])
        self.assertGreater(up, down * 1.2)

    def test_a_flat_kilometre_takes_about_a_quarter_of_an_hour(self):
        self.assertAlmostEqual(walking_seconds([0, 1000], [300, 300]) / 60, 19.8, delta=0.5)

    def test_simplifying_keeps_the_corners(self):
        self.assertEqual(simplify([(0, 0), (5, 0.2), (10, 0), (10, 10)]), [(0, 0), (10, 0), (10, 10)])


class Routes(unittest.TestCase):
    def setUp(self):
        # A square with a short cut across it, up a hill to the north.
        self.network = Network([
            trail("south", (0, 0), (200, 0)),
            trail("west", (0, 0), (0, 400), slope=0.1),
            trail("east", (200, 0), (200, 400), slope=0.1),
            trail("short-cut", (0, 200), (200, 200), slope=0.1),
            trail("north", (0, 400), (200, 400), slope=0.1),
        ], [], None)
        self.places = {"home": {"at": at(0, 0)}}

    def find(self, **route):
        steps = find_steps(self.network, {"place": "home", **route}, self.places)
        return [self.network.stretches[number]["trailIds"][0] for number, _ in steps], steps

    def test_follows_the_trails_in_order_even_when_there_is_a_shorter_way(self):
        names, _ = self.find(trails=["west", "north", "east", "south"])
        self.assertEqual(names, ["west", "west", "north", "east", "east", "south"])

    def test_turns_back_where_it_is_told_to(self):
        names, steps = self.find(trails=["west"], turnBackAt=at(0, 200))
        self.assertEqual(names, ["west", "west"])
        self.assertEqual(steps[0][1], -steps[1][1])

    def test_measures_the_climb_and_the_descent(self):
        _, steps = self.find(trails=["west", "short-cut", "east", "south"])
        measured = measure(self.network, steps)
        self.assertEqual(measured["level"], "easier")
        self.assertAlmostEqual(measured["climb"], 20, delta=1)

    def test_leaves_out_going_somewhere_and_straight_back(self):
        stretches = [{"from": 0, "to": 1}, {"from": 1, "to": 2}, {"from": 1, "to": 3}]
        self.assertEqual(without_spurs([(0, 1), (1, 1), (1, -1), (2, 1)], stretches), [(0, 1), (2, 1)])

    def test_steep_or_long_routes_are_harder(self):
        self.assertEqual(get_level(60, 150, 100, 0), "easier")
        self.assertEqual(get_level(60, 150, 100, 20), "moderate")
        self.assertEqual(get_level(60, 150, 0, 200), "hard")
        self.assertEqual(get_level(190, 150, 0, 0), "hard")


if __name__ == "__main__":
    unittest.main()
