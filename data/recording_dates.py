"""Month filters shared by the recording scripts. Recordings are stored under YYYY/MM/."""

import argparse
import re


def month(value):
    """argparse type for a YYYY-MM option."""
    if not re.fullmatch(r"\d{4}-(0[1-9]|1[0-2])", value):
        raise argparse.ArgumentTypeError(f"{value!r} is not a month like 2025-01")
    return value


def is_in_range(year, month_number, since=None, until=None):
    """Whether a YYYY, MM folder falls in the range. Both ends are included."""
    recorded = f"{year}-{month_number}"
    return (since is None or recorded >= since) and (until is None or recorded <= until)
