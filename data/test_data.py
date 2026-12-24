"""Run with: python -m unittest discover data"""

import argparse
import json
import unittest
from pathlib import Path

from descriptions import load_descriptions, problems
from recording_dates import is_in_range, month
from steepness import bearing, chevrons, steep_sections
from trail_stats import Elevations, densify, is_hill, resample, smooth, total_climb, trail_stats

POINTS = [(44.5, -80.35), (44.51, -80.35), (44.52, -80.35)]
KNOWN_HEIGHTS = {
    (44.5139, -80.3459): 401.308,
    (44.5203, -80.3467): 280.043,
    (44.531, -80.3893): 248.391,
    (44.5253, -80.3674): 400.218,
}


class RecordingDates(unittest.TestCase):
    def test_since_includes_its_own_month_and_later(self):
        self.assertFalse(is_in_range("2025", "05", since="2025-06"))
        self.assertTrue(is_in_range("2025", "06", since="2025-06"))
        self.assertTrue(is_in_range("2026", "01", since="2025-06"))

    def test_until_includes_its_own_month_and_earlier(self):
        self.assertTrue(is_in_range("2025", "01", until="2025-06"))
        self.assertTrue(is_in_range("2025", "06", until="2025-06"))
        self.assertFalse(is_in_range("2025", "07", until="2025-06"))

    def test_rejects_other_date_formats(self):
        for value in ("2025/01", "2025-1", "2025-13", "2025"):
            with self.assertRaises(argparse.ArgumentTypeError):
                month(value)


class TrailStats(unittest.TestCase):
    def test_counts_climb_and_descent_separately(self):
        stats = trail_stats(POINTS, [100, 150, 120])
        self.assertAlmostEqual(stats["distance"], 2223, delta=2)
        self.assertEqual((stats["gain"], stats["descent"]), (50, 30))

    def test_resamples_evenly_and_keeps_the_ends(self):
        uneven = [(44.5, -80.35), (44.501, -80.35), (44.52, -80.35)]
        samples = resample(uneven, [100, 110, 300], 5)
        self.assertEqual((samples[0][1], samples[-1][1]), (100, 300))
        for (point, _), latitude in zip(samples, (44.5, 44.505, 44.51, 44.515, 44.52)):
            self.assertAlmostEqual(point[0], latitude, places=4)

    def test_resamples_a_trail_with_repeated_points(self):
        self.assertEqual([v for _, v in resample([POINTS[0]] * 2, [100, 100], 3)], [100] * 3)

    def test_smoothing_flattens_zigzags_but_keeps_the_ends(self):
        zigzag = [(i, i % 2) for i in range(9)]
        smoothed = smooth(zigzag, 2)
        self.assertEqual((smoothed[0], smoothed[-1]), (zigzag[0], zigzag[-1]))
        self.assertLess(max(y for _, y in smoothed[2:-2]) - min(y for _, y in smoothed[2:-2]), 0.3)

    def test_ignores_small_rises_and_dips(self):
        self.assertEqual(total_climb([100, 101, 100, 101, 100]), 0)
        self.assertEqual(total_climb([100, 110, 109, 120]), 20)
        self.assertEqual(total_climb([100, 110, 105, 120]), 25)

    def test_densify_fills_long_gaps_and_keeps_every_point(self):
        dense = densify(POINTS, spacing=100)
        self.assertEqual((dense[0], dense[-1]), (POINTS[0], POINTS[-1]))
        self.assertIn(POINTS[1], dense)
        flat = [0] * len(dense)
        self.assertAlmostEqual(trail_stats(dense, flat)["distance"], 2223, delta=2)
        self.assertGreater(len(dense), 22)


def hill(*slopes):
    """A line running north. Each slope is (metres, percent grade)."""
    points, heights, distance_m, height = [], [], 0, 100
    for length, grade in slopes:
        for _ in range(length // 5):
            points.append((44.5 + distance_m / 111111, -80.35))
            heights.append(height)
            distance_m += 5
            height += 5 * grade / 100
    return points, heights


class Steepness(unittest.TestCase):
    def test_finds_only_the_steep_part(self):
        [section] = steep_sections(*hill((200, 5), (100, 30), (200, 5)))
        self.assertAlmostEqual(section["start"], 0.4, delta=0.03)
        self.assertAlmostEqual(section["end"], 0.6, delta=0.03)
        self.assertAlmostEqual(section["length"], 100, delta=20)
        self.assertEqual((section["grade"], section["isVerySteep"]), (30, False))

    def test_marks_very_steep_sections(self):
        [section] = steep_sections(*hill((100, 0), (100, 45), (100, 0)))
        self.assertTrue(section["isVerySteep"])

    def test_ignores_gentle_trails_and_single_bumps(self):
        self.assertEqual(steep_sections(*hill((500, 20))), [])
        self.assertEqual(steep_sections(*hill((100, 0), (10, 40), (100, 0))), [])
        self.assertEqual(steep_sections(*hill((10, 40))), [])

    def test_joins_sections_that_nearly_touch(self):
        near = hill((100, 0), (60, 40), (10, 5), (60, 40), (100, 0))
        far = hill((100, 0), (60, 40), (100, 5), (60, 40), (100, 0))
        self.assertEqual(len(steep_sections(*near)), 1)
        self.assertEqual(len(steep_sections(*far)), 2)

    def test_length_limits_do_not_depend_on_rounding(self):
        # The same steep part on trails of slightly different lengths, so with different steps.
        found = set()
        for extra_m in range(5):
            points, heights = hill((200, 0), (30, 40), (200, 0))
            points.append((points[-1][0] + (extra_m + 1) / 111111, -80.35))
            heights.append(heights[-1])
            found.add(len(steep_sections(points, heights)))
        self.assertEqual(found, {1})

    def test_measures_a_full_window_at_the_ends(self):
        # 40% for the first 10 m only is a bump, not a steep trail.
        self.assertEqual(steep_sections(*hill((10, 40), (200, 5))), [])

    def test_does_not_join_a_climb_to_a_drop(self):
        up, down = steep_sections(*hill((100, 40), (100, -40)))
        self.assertLess(up["end"], down["start"])
        self.assertEqual((up["isDrop"], down["isDrop"]), (False, True))

    def test_chevrons_point_uphill_both_ways(self):
        for grade, expected in ((40, 0), (-40, 180)):
            [section] = steep_sections(*hill((150, grade)))
            for _, direction, _ in chevrons(section):
                self.assertAlmostEqual(direction, expected, delta=1)

    def test_every_section_has_one_middle_chevron(self):
        for length in (30, 60, 150, 400):
            [section] = steep_sections(*hill((length, 40)))
            marks = chevrons(section)
            self.assertEqual([rank for _, _, rank in marks].count(0), 1)
            self.assertEqual(marks[len(marks) // 2][2], 0)

    def test_bearings(self):
        self.assertAlmostEqual(bearing((44.5, -80.35), (44.5, -80.34)), 90)
        self.assertAlmostEqual(bearing((44.5, -80.35), (44.5, -80.36)), 270)


class Descriptions(unittest.TestCase):
    WRITTEN = {"river-route": {"text": "A climb.", "length": 1000, "climb": 90}}

    def test_accepts_small_changes_to_a_trail(self):
        self.assertEqual(problems(self.WRITTEN, {"river-route": (1080, 99)}), [])

    def test_asks_for_another_look_when_a_trail_has_changed(self):
        [found] = problems(self.WRITTEN, {"river-route": (1000, 120)})
        self.assertIn("climb is now 120 m instead of 90 m", found)

    def test_finds_missing_and_leftover_descriptions(self):
        found = problems(self.WRITTEN, {"new-trail": (100, 10)})
        self.assertEqual(
            found, ["new-trail: has no description", "river-route: there is no such trail"]
        )

    def test_the_app_has_the_latest_text(self):
        trails = json.loads((Path(__file__).parent / "json" / "all_trails.json").read_text())
        in_app = {
            feature["properties"]["id"]: feature["properties"]["description"]
            for feature in trails["features"]
        }
        written = {trail_id: entry["text"] for trail_id, entry in load_descriptions().items()}
        self.assertEqual(in_app, written)

    def test_descriptions_are_short(self):
        # Two lines on a phone at most.
        for trail_id, entry in load_descriptions().items():
            self.assertLessEqual(len(entry["text"]), 80, trail_id)

    def test_only_hills_have_a_top_and_bottom(self):
        self.assertTrue(is_hill([100, 120]))
        self.assertFalse(is_hill([100, 110]))
        self.assertFalse(is_hill([100, 130, 110]))
        self.assertFalse(is_hill([412, 393, 436]))


class Terrain(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.elevations = Elevations()

    def test_reads_known_heights(self):
        # The same lookups as the app's TerrainModel (src/services/TerrainModel.ts).
        for (lat, lon), height in KNOWN_HEIGHTS.items():
            self.assertAlmostEqual(self.elevations.at(lat, lon), height, places=2)

    def test_rejects_points_outside_the_grid(self):
        with self.assertRaises(ValueError):
            self.elevations.for_points([(44.0, -80.35)])

    def test_every_trail_is_inside_the_grid(self):
        trails = json.loads((Path(__file__).parent / "json" / "all_trails.json").read_text())
        for trail in trails["features"]:
            self.elevations.for_points([(lat, lon) for lon, lat in trail["geometry"]["coordinates"]])


if __name__ == "__main__":
    unittest.main()
