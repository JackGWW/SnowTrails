"""Run with: python -m unittest discover data"""

import argparse
import json
import unittest
from pathlib import Path

from recording_dates import is_in_range, month
from trail_stats import Elevations, densify, describe, total_climb, trail_stats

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

    def test_describes_short_and_long_trails(self):
        self.assertEqual(describe({"distance": 768.4, "gain": 17, "descent": 5}), "768m  -  17m↑ 5m↓")
        self.assertEqual(describe({"distance": 1234, "gain": 0, "descent": 5}), "1.23km  -  0m↑ 5m↓")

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
