#!/usr/bin/env python3
"""
Upload legacy SnowTrails recordings to R2 via the upload worker.

Legacy files have human-readable names that don't match the worker's
timestamp-uuid.gpx format, so this script derives a timestamp from the
filename (or falls back to file mtime) and generates a synthetic R2 key.

Usage:
  source venv/bin/activate
  python upload_legacy_recordings.py                     # dry run
  python upload_legacy_recordings.py --upload            # actually upload
  python upload_legacy_recordings.py --dir recordings/2024/01 --upload
"""

import argparse
import base64
import json
import os
import re
import secrets
import sys
import time
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

DEFAULT_DIR = Path(__file__).parent / 'recordings' / '2024' / '01'

# Patterns tried in order to extract a date from the filename stem.
# Each is (regex, strptime_format). First match wins.
_DATE_PATTERNS = [
    (r'^(\d{4}_\d{2}_\d{2}_\d{2}_\d{2}_\d{2})', '%Y_%m_%d_%H_%M_%S'),
    (r'^(\d{4}_\d{2}_\d{2})',                     '%Y_%m_%d'),
    (r'^(\d{4}-\d{2}-\d{2})',                     '%Y-%m-%d'),
    (r'^(\d{2}_\d{2}_(\d{4}))',                   None),   # MM_DD_YYYY — handled specially
]


def _parse_date_from_stem(stem: str) -> datetime | None:
    for pattern, fmt in _DATE_PATTERNS:
        m = re.search(pattern, stem)
        if not m:
            continue
        if fmt is None:
            # MM_DD_YYYY
            parts = m.group(1).split('_')
            try:
                return datetime(int(parts[2]), int(parts[0]), int(parts[1]), tzinfo=timezone.utc)
            except ValueError:
                continue
        try:
            return datetime.strptime(m.group(1), fmt).replace(tzinfo=timezone.utc)
        except ValueError:
            continue
    return None


def derive_r2_key(path: Path, year_month: str) -> str:
    """Return a valid YYYY/MM/timestamp-uuid.gpx key for the file."""
    stem = path.stem
    dt = _parse_date_from_stem(stem)
    if dt is None:
        dt = datetime.fromtimestamp(path.stat().st_mtime, tz=timezone.utc)
    ts_ms = int(dt.timestamp() * 1000)
    uid = secrets.token_hex(4)
    return f'{year_month}/{ts_ms}-{uid}.gpx'


def load_env() -> tuple[str, str]:
    env_file = Path(__file__).parent.parent / '.env'
    if env_file.exists():
        for line in env_file.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith('#') and '=' in line:
                k, v = line.split('=', 1)
                os.environ.setdefault(k.strip(), v.strip())

    endpoint = os.environ.get('EXPO_PUBLIC_CLOUDFLARE_UPLOAD_ENDPOINT')
    api_key = os.environ.get('EXPO_PUBLIC_CLOUDFLARE_UPLOAD_API_KEY')

    missing = [n for n, v in [
        ('EXPO_PUBLIC_CLOUDFLARE_UPLOAD_ENDPOINT', endpoint),
        ('EXPO_PUBLIC_CLOUDFLARE_UPLOAD_API_KEY', api_key),
    ] if not v]
    if missing:
        print(f'Error: missing env vars: {", ".join(missing)}')
        sys.exit(1)

    return endpoint, api_key


def upload_file(path: Path, r2_key: str, endpoint: str, api_key: str) -> bool:
    raw = path.read_bytes()
    content_b64 = base64.b64encode(raw).decode()

    payload = json.dumps({
        'filename': r2_key,
        'content': content_b64,
        'metadata': {'source': 'legacy-import', 'original_name': path.name},
    }).encode()

    req = urllib.request.Request(
        endpoint,
        data=payload,
        headers={
            'Content-Type': 'application/json',
            'X-API-Key': api_key,
            'User-Agent': 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        },
        method='POST',
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as resp:
            return resp.status == 200
    except urllib.error.HTTPError as e:
        body = e.read().decode(errors='replace')
        print(f'  HTTP {e.code}: {body}')
        return False
    except Exception as e:
        print(f'  Error: {e}')
        return False


def main():
    parser = argparse.ArgumentParser(description='Upload legacy recordings to R2')
    parser.add_argument('--dir', default=str(DEFAULT_DIR), help='Directory of .gpx files')
    parser.add_argument('--upload', action='store_true', help='Actually upload (default is dry run)')
    args = parser.parse_args()

    src_dir = Path(args.dir)
    if not src_dir.is_dir():
        print(f'Error: {src_dir} is not a directory')
        sys.exit(1)

    files = sorted(src_dir.glob('*.gpx'))
    if not files:
        print('No .gpx files found')
        sys.exit(0)

    # Infer YYYY/MM from the directory path (last two components)
    parts = src_dir.parts
    year_month = f'{parts[-2]}/{parts[-1]}'

    if not args.upload:
        print(f'DRY RUN — {len(files)} files from {src_dir}')
        print(f'R2 key prefix: recordings/{year_month}/')
        print()
        for f in files:
            key = derive_r2_key(f, year_month)
            size_kb = f.stat().st_size // 1024
            print(f'  {f.name:<50} → recordings/{key}  ({size_kb} KB)')
        print(f'\nRun with --upload to upload.')
        return

    endpoint, api_key = load_env()
    print(f'Uploading {len(files)} files to {endpoint}')
    print()

    ok = failed = 0
    for i, f in enumerate(files, 1):
        key = derive_r2_key(f, year_month)
        size_kb = f.stat().st_size // 1024
        print(f'[{i:3}/{len(files)}] {f.name} ({size_kb} KB)', end=' ', flush=True)
        if upload_file(f, key, endpoint, api_key):
            print('✓')
            ok += 1
        else:
            print('✗')
            failed += 1
        time.sleep(0.1)  # be polite to the worker

    print(f'\nDone: {ok} uploaded, {failed} failed')
    if failed:
        sys.exit(1)


if __name__ == '__main__':
    main()
