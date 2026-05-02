#!/usr/bin/env python3
"""
Process locally downloaded SnowTrails snowshoe recordings.

Reads GPX files from data/recordings/, identifies any sustained fast-motion
bursts (>~14 km/h — chairlifts, skiing, or driving back to the car) and
strips them out, drops overnight/stationary noise, and writes one cleaned
per-season GPX containing snowshoeing-only tracks.

Run download_recordings.py first to fetch the files from R2.

Usage:
  source venv/bin/activate
  python process_recordings.py                           # process all
  python process_recordings.py --since 2025-01           # from Jan 2025
  python process_recordings.py --until 2025-06           # up to June 2025
  python process_recordings.py --min-distance 500        # at least 500m
  python process_recordings.py --output summary.json     # write JSON output
"""

import argparse
import json
import sys
from pathlib import Path
from datetime import datetime, timedelta, timezone

import gpxpy

RECORDINGS_DIR = Path(__file__).parent / 'recordings'

# Non-snowshoe burst detection. Any sustained motion above _NON_SNOWSHOE_SPEED_MS
# is treated as ski/lift/driving and removed from the season output. The
# thresholds are tuned to leave normal snowshoe pace (~3–5 km/h) untouched.
_NON_SNOWSHOE_SPEED_MS = 4.0  # m/s (~14 km/h) – upper bound of plausible snowshoe pace
_NON_SNOWSHOE_MIN_RUN_S = 20  # ignore single-sample GPS spikes
_NON_SNOWSHOE_MERGE_GAP_S = 1800  # merge bursts within 30 min into one session
_NON_SNOWSHOE_BUFFER_S = 120  # padding removed on each side of a session

# Track-segment splitting (applied to the surviving snowshoe points)
_GAP_SPLIT_S = 120       # seconds – split into a new segment at gaps larger than this
_MIN_SEG_POINTS = 5      # minimum points to keep a segment after splitting
_MIN_SEG_DURATION_S = 300  # seconds – drop segments shorter than this (filters overnight noise)
_MIN_SEG_BBOX_M = 100    # metres – drop segments whose bounding box is smaller than this in both axes (filters stationary GPS noise)


def _get_speed(pt):
    """Return the st:speed extension value (m/s) from a GPXTrackPoint, or None."""
    for child in pt.extensions:
        tag = child.tag.split('}')[-1]
        if tag == 'speed':
            try:
                return float(child.text)
            except (ValueError, TypeError):
                pass
    return None


def detect_non_snowshoe_zones(track_points):
    """
    Return (start_time, end_time) UTC pairs covering motion too fast to be snowshoeing.

    Each burst is any sustained stretch above _NON_SNOWSHOE_SPEED_MS for at least
    _NON_SNOWSHOE_MIN_RUN_S seconds. Bursts within _NON_SNOWSHOE_MERGE_GAP_S of
    each other are merged into one session and padded by _NON_SNOWSHOE_BUFFER_S
    on both sides. Callers (e.g. write_season_gpx_files) drop every point falling
    inside these zones, leaving snowshoeing-only data.
    """
    bursts = []
    burst_start = None
    for i, pt in enumerate(track_points):
        is_fast = _get_speed(pt) is not None and _get_speed(pt) > _NON_SNOWSHOE_SPEED_MS
        if is_fast and burst_start is None:
            burst_start = i
        elif not is_fast and burst_start is not None:
            if pt.time and track_points[burst_start].time:
                dur = (track_points[i - 1].time - track_points[burst_start].time).total_seconds()
                if dur >= _NON_SNOWSHOE_MIN_RUN_S:
                    bursts.append((track_points[burst_start].time, track_points[i - 1].time))
            burst_start = None
    if burst_start is not None and track_points[burst_start].time:
        bursts.append((track_points[burst_start].time, track_points[-1].time))

    if not bursts:
        return []

    sessions = [[bursts[0][0], bursts[0][1]]]
    for start, end in bursts[1:]:
        if (start - sessions[-1][1]).total_seconds() <= _NON_SNOWSHOE_MERGE_GAP_S:
            sessions[-1][1] = end
        else:
            sessions.append([start, end])

    buf = timedelta(seconds=_NON_SNOWSHOE_BUFFER_S)
    return [(s[0] - buf, s[1] + buf) for s in sessions]


def parse_gpx(path):
    """Parse a GPX file and return a dict of recording data."""
    try:
        with open(path) as f:
            gpx = gpxpy.parse(f)
    except Exception as e:
        print(f'  Warning: could not parse {path.name}: {e}', file=sys.stderr)
        return None

    # Pull stats from the custom st: extensions in <metadata>
    metadata_ext = {}
    if gpx.metadata_extensions:
        for child in gpx.metadata_extensions:
            tag = child.tag.split('}')[-1] if '}' in child.tag else child.tag
            try:
                metadata_ext[tag] = float(child.text) if child.text else None
            except (ValueError, TypeError):
                metadata_ext[tag] = child.text

    # Collect track points
    raw_pts = [pt for track in gpx.tracks for seg in track.segments for pt in seg.points]
    points = [
        {'lat': pt.latitude, 'lon': pt.longitude, 'ele': pt.elevation, 'time': pt.time}
        for pt in raw_pts
    ]

    start_time = gpx.time or (points[0]['time'] if points else None)

    # Fall back to computing distance/elevation from track points if extensions absent
    distance = metadata_ext.get('distance') or gpx.length_3d()
    elevation_gain = metadata_ext.get('elevationGain') or gpx.get_uphill_downhill().uphill
    duration = metadata_ext.get('duration')
    if duration is None and points and points[-1]['time'] and points[0]['time']:
        duration = (points[-1]['time'] - points[0]['time']).total_seconds()

    # Non-snowshoe fraction: share of duration spent at ski/lift/driving pace.
    # Recordings that are mostly non-snowshoe motion (e.g. a drive accidentally
    # left recording) can be filtered out via --max-non-snowshoe-fraction.
    non_snowshoe_zones = detect_non_snowshoe_zones(raw_pts)
    if non_snowshoe_zones and duration:
        non_snowshoe_s = sum((e - s).total_seconds() for s, e in non_snowshoe_zones)
        non_snowshoe_fraction = round(min(non_snowshoe_s / duration, 1.0), 3)
    else:
        non_snowshoe_fraction = 0.0

    # Largest time gap between consecutive points
    max_gap_s = 0
    for i in range(1, len(points)):
        if points[i]['time'] and points[i - 1]['time']:
            gap = (points[i]['time'] - points[i - 1]['time']).total_seconds()
            if gap > max_gap_s:
                max_gap_s = gap

    return {
        'file': str(path.relative_to(RECORDINGS_DIR.parent)),
        'start_time': start_time.isoformat() if start_time else None,
        'distance_m': round(distance, 1) if distance is not None else None,
        'elevation_gain_m': round(elevation_gain, 1) if elevation_gain is not None else None,
        'duration_s': round(duration) if duration is not None else None,
        'point_count': len(points),
        'non_snowshoe_fraction': non_snowshoe_fraction,
        'max_gap_s': round(max_gap_s),
        'device': metadata_ext.get('device'),
        'app': metadata_ext.get('app'),
    }


def load_recordings(since=None, until=None):
    if not RECORDINGS_DIR.exists():
        print(f'Error: {RECORDINGS_DIR} does not exist. Run download_recordings.py first.')
        sys.exit(1)

    gpx_files = sorted(RECORDINGS_DIR.rglob('*.gpx'))
    if not gpx_files:
        print('No GPX files found. Run download_recordings.py first.')
        sys.exit(0)

    results = []
    for path in gpx_files:
        parts = path.relative_to(RECORDINGS_DIR).parts
        # Only process files nested under YYYY/MM; skip generated output files
        if len(parts) < 2:
            continue
        month_str = f'{parts[0]}/{parts[1]}'
        if since and month_str < since:
            continue
        if until and month_str > until:
            continue

        rec = parse_gpx(path)
        if rec:
            results.append(rec)

    return results


def filter_recordings(recordings, min_distance=None, max_distance=None,
                      min_points=10, min_point_density=50, max_non_snowshoe_fraction=None):
    if min_points is not None:
        recordings = [r for r in recordings if r['point_count'] >= min_points]
    if min_point_density is not None:
        def density(r):
            if not r['distance_m']:
                return 0
            return r['point_count'] / (r['distance_m'] / 1000)
        recordings = [r for r in recordings if density(r) >= min_point_density]
    if min_distance is not None:
        recordings = [r for r in recordings if (r['distance_m'] or 0) >= min_distance]
    if max_distance is not None:
        recordings = [r for r in recordings if (r['distance_m'] or 0) <= max_distance]
    if max_non_snowshoe_fraction is not None:
        recordings = [
            r for r in recordings
            if r.get('non_snowshoe_fraction', 0) <= max_non_snowshoe_fraction
        ]
    return recordings


def get_season(start_time):
    """Return season string like '2025-2026'. Seasons run Aug–Jul."""
    if start_time.month >= 8:
        return f'{start_time.year}-{start_time.year + 1}'
    return f'{start_time.year - 1}-{start_time.year}'


def write_season_gpx_files(recordings):
    """Write one cleaned `season_<YYYY-YYYY>.gpx` per season.

    Each output contains snowshoeing-only tracks: every point falling inside
    a non-snowshoe zone (chairlift/ski/driving) is dropped, the surviving
    points are split into segments at any GPS gap >_GAP_SPLIT_S, and any
    sub-threshold fragments (overnight wake-ups, stationary noise) are
    discarded. Each surviving segment is written as its own <trk>.
    """
    import gpxpy.gpx as gpx_module
    from collections import defaultdict

    by_season = defaultdict(list)
    for rec in recordings:
        if rec['start_time']:
            dt = datetime.fromisoformat(rec['start_time'])
            season = get_season(dt)
        else:
            season = 'unknown'
        by_season[season].append(rec)

    print()
    for season, recs in sorted(by_season.items()):
        combined = gpx_module.GPX()
        combined.name = f'SnowTrails {season}'
        n_trimmed = 0

        for rec in recs:
            src = RECORDINGS_DIR.parent / rec['file']
            try:
                with open(src) as f:
                    gpx = gpxpy.parse(f)
            except Exception as e:
                print(f'  Warning: skipping {src.name}: {e}', file=sys.stderr)
                continue

            for track in gpx.tracks:
                all_pts = [pt for seg in track.segments for pt in seg.points]
                non_snowshoe_zones = detect_non_snowshoe_zones(all_pts)
                was_trimmed = bool(non_snowshoe_zones)

                new_track = gpx_module.GPXTrack()
                new_track.name = src.stem
                current_seg = gpx_module.GPXTrackSegment()

                for i, pt in enumerate(all_pts):
                    in_non_snowshoe = pt.time and any(
                        s <= pt.time <= e for s, e in non_snowshoe_zones
                    )
                    if i > 0 and all_pts[i - 1].time and pt.time:
                        _dt_s = (pt.time - all_pts[i - 1].time).total_seconds()
                        big_gap = _dt_s > _GAP_SPLIT_S or _dt_s < 0
                    else:
                        big_gap = False
                    if big_gap:
                        was_trimmed = True

                    if in_non_snowshoe or big_gap:
                        if len(current_seg.points) >= _MIN_SEG_POINTS:
                            new_track.segments.append(current_seg)
                        current_seg = gpx_module.GPXTrackSegment()
                        if in_non_snowshoe:
                            continue

                    current_seg.points.append(gpx_module.GPXTrackPoint(
                        latitude=pt.latitude,
                        longitude=pt.longitude,
                        elevation=pt.elevation,
                        time=pt.time,
                    ))

                if len(current_seg.points) >= _MIN_SEG_POINTS:
                    new_track.segments.append(current_seg)

                # For recordings that were split (non-snowshoe zones or gaps), drop
                # sub-threshold fragments — e.g. overnight GPS wake-ups. Untrimmed
                # recordings keep all segments so short-but-complete connector
                # trails are not discarded.
                if was_trimmed:
                    def _seg_ok(seg):
                        if len(seg.points) < 2:
                            return False
                        if not (seg.points[0].time and seg.points[-1].time):
                            return False
                        if (seg.points[-1].time - seg.points[0].time).total_seconds() < _MIN_SEG_DURATION_S:
                            return False
                        lats = [p.latitude for p in seg.points]
                        lons = [p.longitude for p in seg.points]
                        lat_m = (max(lats) - min(lats)) * 111_000
                        lon_m = (max(lons) - min(lons)) * 111_000
                        return lat_m >= _MIN_SEG_BBOX_M or lon_m >= _MIN_SEG_BBOX_M
                    new_track.segments = [seg for seg in new_track.segments if _seg_ok(seg)]

                # Each segment becomes its own track so viewers like Garmin BaseCamp
                # don't draw a connecting line between segments of the same track.
                for seg in new_track.segments:
                    t = gpx_module.GPXTrack()
                    t.name = new_track.name
                    t.segments.append(seg)
                    combined.tracks.append(t)
                if new_track.segments and was_trimmed:
                    n_trimmed += 1

        output_path = RECORDINGS_DIR / f'season_{season}.gpx'
        output_path.write_text(combined.to_xml())
        trim_note = f', {n_trimmed} trimmed' if n_trimmed else ''
        print(f'  Wrote {len(combined.tracks)} tracks → {output_path.name}{trim_note}')


def aggregate(recordings):
    count = len(recordings)
    total_distance = sum(r['distance_m'] for r in recordings if r['distance_m'])
    total_elevation = sum(r['elevation_gain_m'] for r in recordings if r['elevation_gain_m'])
    total_duration = sum(r['duration_s'] for r in recordings if r['duration_s'])
    total_points = sum(r['point_count'] for r in recordings)

    return {
        'count': count,
        'total_distance_km': round(total_distance / 1000, 2),
        'total_elevation_gain_m': round(total_elevation, 1),
        'total_duration_h': round(total_duration / 3600, 2),
        'total_track_points': total_points,
        'avg_distance_km': round(total_distance / 1000 / count, 2) if count else 0,
        'avg_elevation_gain_m': round(total_elevation / count, 1) if count else 0,
    }


def main():
    parser = argparse.ArgumentParser(
        description='Process SnowTrails snowshoe recordings (strips ski/lift/driving bursts).'
    )
    parser.add_argument('--since', metavar='YYYY-MM', help='Include recordings from this month onwards')
    parser.add_argument('--until', metavar='YYYY-MM', help='Include recordings up to this month')
    parser.add_argument('--min-distance', type=float, metavar='METERS', help='Minimum recording distance')
    parser.add_argument('--max-distance', type=float, metavar='METERS', help='Maximum recording distance')
    parser.add_argument('--min-points', type=int, default=10, metavar='N', help='Minimum track point count (default: 10)')
    parser.add_argument('--min-point-density', type=float, default=50, metavar='PTS_PER_KM', help='Minimum points per km (default: 50)')
    parser.add_argument('--max-non-snowshoe-fraction', type=float, default=None, metavar='0-1',
                        help='Exclude recordings where ski/lift/driving exceeds this fraction of duration (e.g. 0.5)')
    parser.add_argument('--output', metavar='FILE', help='Write JSON summary to file')
    parser.add_argument('--verbose', action='store_true', help='Print per-recording details')
    args = parser.parse_args()

    print('Loading recordings...')
    recordings = load_recordings(since=args.since, until=args.until)
    print(f'Loaded {len(recordings)} recordings')

    recordings = filter_recordings(
        recordings,
        min_distance=args.min_distance,
        max_distance=args.max_distance,
        min_points=args.min_points,
        min_point_density=args.min_point_density,
        max_non_snowshoe_fraction=args.max_non_snowshoe_fraction,
    )
    print(f'After filters: {len(recordings)} recordings')

    if not recordings:
        return

    stats = aggregate(recordings)

    print('\n--- Summary ---')
    print(f'  Recordings:      {stats["count"]}')
    print(f'  Total distance:  {stats["total_distance_km"]} km')
    print(f'  Total elevation: {stats["total_elevation_gain_m"]} m gain')
    print(f'  Total duration:  {stats["total_duration_h"]} hours')
    print(f'  Track points:    {stats["total_track_points"]}')
    print(f'  Avg distance:    {stats["avg_distance_km"]} km/recording')

    if args.verbose:
        print('\n--- Recordings ---')
        for r in recordings:
            dist = f'{r["distance_m"]/1000:.1f}km' if r['distance_m'] else '?'
            ele = f'{r["elevation_gain_m"]:.0f}m↑' if r['elevation_gain_m'] else '?'
            print(f'  {r["start_time"][:10] if r["start_time"] else "?"} {dist} {ele} {r["file"]}')

    if args.output:
        output = {
            'generated_at': datetime.now(timezone.utc).isoformat(),
            'filters': {
                'since': args.since,
                'until': args.until,
                'min_distance_m': args.min_distance,
                'max_distance_m': args.max_distance,
                'min_points': args.min_points,
                'min_point_density': args.min_point_density,
                'max_non_snowshoe_fraction': args.max_non_snowshoe_fraction,
            },
            'summary': stats,
            'recordings': recordings,
        }
        Path(args.output).write_text(json.dumps(output, indent=2, default=str))
        print(f'\nWrote {args.output}')

    write_season_gpx_files(recordings)


if __name__ == '__main__':
    main()
