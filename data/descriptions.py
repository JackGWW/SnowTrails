"""The line on each trail's card, from descriptions.json.

They are written by hand, not worked out. The chart below already shows where a trail is steep, so
the text has to add something else: how it compares with other trails, why to pick it, where it
goes, or a bit of character. Comparisons have to be true of the ground, and places have to be on
the paper map.

`length` and `climb` are what the trail measured, in metres, when its text was written, so that a
trail that has been moved doesn't keep a description that is no longer true.
"""

import json
from pathlib import Path

DESCRIPTIONS_PATH = Path(__file__).with_name("descriptions.json")

# Smaller changes than both of these don't change what a trail is like.
MAX_CHANGE = 0.1
MAX_CHANGE_M = 10


def load_descriptions():
    return json.loads(DESCRIPTIONS_PATH.read_text(encoding="utf-8"))


def problems(descriptions, measured):
    """What has to be fixed in descriptions.json. `measured` is each trail's (length, climb) by id."""
    found = [f"{trail_id}: has no description" for trail_id in measured if trail_id not in descriptions]
    for trail_id, written in descriptions.items():
        if trail_id not in measured:
            found.append(f"{trail_id}: there is no such trail")
            continue
        for name, now in zip(("length", "climb"), measured[trail_id]):
            change = abs(now - written[name])
            if change > MAX_CHANGE_M and change > MAX_CHANGE * written[name]:
                found.append(
                    f"{trail_id}: {name} is now {now:.0f} m instead of {written[name]} m. "
                    "Check that the text is still true, then update the numbers"
                )
    return found
