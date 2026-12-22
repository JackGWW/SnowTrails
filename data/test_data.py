"""Run with: python -m unittest discover data"""

import argparse
import json
import tempfile
import unittest
from pathlib import Path

from recording_dates import is_in_range, month
from trail_stats import Elevations, describe, trail_stats

POINTS = [(44.5, -80.35), (44.51, -80.35), (44.52, -80.35)]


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

    def test_fetches_a_whole_trail_when_any_point_is_new(self):
        with tempfile.TemporaryDirectory() as folder:
            cache = Path(folder) / "cache.json"
            cache.write_text(json.dumps({"44.5,-80.35": 999}))
            requested = []

            def fetch(lat, lon):
                requested.append((lat, lon))
                return 200

            self.assertEqual(Elevations(cache, fetch).for_points(POINTS), [200, 200, 200])
            self.assertEqual(requested, POINTS)

            # Everything is cached now, so a new run doesn't fetch anything.
            self.assertEqual(Elevations(cache, None).for_points(POINTS), [200, 200, 200])


if __name__ == "__main__":
    unittest.main()
