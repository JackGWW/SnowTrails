#!/usr/bin/env python3
"""
Download SnowTrails recordings from Cloudflare R2.

Setup:
  1. Go to Cloudflare Dashboard → R2 → Manage R2 API Tokens
  2. Create a token with "Object Read" permission for the `snowtrails` bucket
  3. Copy the Access Key ID, Secret Access Key, and your Account ID
     (Account ID is in the right sidebar of the Cloudflare dashboard)
  4. Create data/.env with:
       R2_ACCOUNT_ID=...
       R2_ACCESS_KEY_ID=...
       R2_SECRET_ACCESS_KEY=...

Usage:
  source venv/bin/activate
  python download_recordings.py              # download all, skip existing
  python download_recordings.py --force      # re-download everything
  python download_recordings.py --since 2025-01  # only 2025 January onwards
"""

import argparse
import os
import sys
from pathlib import Path

import boto3
from botocore.config import Config

from recording_dates import is_in_range, month

BUCKET = 'snowtrails'
PREFIX = 'recordings/'
LOCAL_DIR = Path(__file__).parent / 'recordings'


def load_env():
    env_file = Path(__file__).parent / '.env'
    if env_file.exists():
        for line in env_file.read_text().splitlines():
            line = line.strip()
            if line and not line.startswith('#') and '=' in line:
                k, v = line.split('=', 1)
                os.environ.setdefault(k.strip(), v.strip())


def get_client():
    account_id = os.environ.get('R2_ACCOUNT_ID')
    access_key = os.environ.get('R2_ACCESS_KEY_ID')
    secret_key = os.environ.get('R2_SECRET_ACCESS_KEY')

    missing = [v for v in ('R2_ACCOUNT_ID', 'R2_ACCESS_KEY_ID', 'R2_SECRET_ACCESS_KEY')
               if not os.environ.get(v)]
    if missing:
        print(f'Error: missing environment variables: {", ".join(missing)}')
        print('See script header for setup instructions.')
        sys.exit(1)

    return boto3.client(
        's3',
        endpoint_url=f'https://{account_id}.r2.cloudflarestorage.com',
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        config=Config(signature_version='s3v4'),
        region_name='auto',
    )


def list_keys(client, since=None):
    keys = []
    paginator = client.get_paginator('list_objects_v2')
    for page in paginator.paginate(Bucket=BUCKET, Prefix=PREFIX):
        for obj in page.get('Contents', []):
            key = obj['Key']
            if since:
                # Key format: recordings/YYYY/MM/timestamp-uuid.gpx
                parts = key[len(PREFIX):].split('/')
                if len(parts) >= 2 and not is_in_range(parts[0], parts[1], since=since):
                    continue
            keys.append(key)
    return keys


def download(client, keys, force=False):
    LOCAL_DIR.mkdir(parents=True, exist_ok=True)
    downloaded = skipped = errors = 0

    for i, key in enumerate(keys, 1):
        rel = key[len(PREFIX):]
        local = LOCAL_DIR / rel
        local.parent.mkdir(parents=True, exist_ok=True)

        if not force and local.exists():
            skipped += 1
            continue

        print(f'  [{i}/{len(keys)}] {rel}', end=' ', flush=True)
        try:
            resp = client.get_object(Bucket=BUCKET, Key=key)
            local.write_bytes(resp['Body'].read())
            print('✓')
            downloaded += 1
        except Exception as e:
            print(f'✗ {e}')
            errors += 1

    return downloaded, skipped, errors


def main():
    parser = argparse.ArgumentParser(description='Download SnowTrails recordings from R2')
    parser.add_argument('--force', action='store_true', help='Re-download existing files')
    parser.add_argument('--since', type=month, metavar='YYYY-MM', help='Only download from this month onwards (e.g. 2025-01)')
    args = parser.parse_args()

    load_env()
    client = get_client()

    print('Listing recordings...')
    keys = list_keys(client, since=args.since)
    print(f'Found {len(keys)} recordings{f" since {args.since}" if args.since else ""}')

    if not keys:
        return

    print(f'Downloading to {LOCAL_DIR}/')
    downloaded, skipped, errors = download(client, keys, force=args.force)
    print(f'\nDone: {downloaded} downloaded, {skipped} already cached, {errors} errors')


if __name__ == '__main__':
    main()
