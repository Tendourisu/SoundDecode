"""Shared MIDI event plan. Uses only the standard library for the export worker."""

import math


CHANNELS = {
    "piano": (0, 0),
    "bass": (1, 33),
    "other": (2, 0),
    "vocals": (3, 53),
    "double": (4, 53),
    "drums": (9, None),
}
OFF, RESET, BEND, ON = range(4)


def plan(line, ticks_per_sec):
    """Yield (absolute tick, order, velocity or wheel, pitch) in wire order.

    Mono vocal curves are fractions of note length. The end sample belongs
    to the last sounding tick, leaving the note-off tick free for a reset and
    a subsequent attack. When several samples share a tick the last wins.
    """
    events = []
    for item in line["notes"]:
        start = round(item["time"] * ticks_per_sec)
        end = max(start + 1, round((item["time"] + item["duration"]) * ticks_per_sec))
        velocity = max(1, min(127, round(127 * item["velocity"])))
        events.append((start, ON, velocity, item["midi"]))
        events.append((end, OFF, 0, item["midi"]))
        if line["id"] not in ("vocals", "double") or not item.get("bend"):
            continue
        wheels = {}
        prev = 0.0
        for pos, cents in item["bend"]:
            if not (
                math.isfinite(pos)
                and math.isfinite(cents)
                and prev <= pos <= 1
                and -190 <= cents <= 190
            ):
                raise ValueError("人声弯音的时间或音分超出范围")
            prev = pos
            tick = min(
                end - 1, round((item["time"] + item["duration"] * pos) * ticks_per_sec)
            )
            wheels[tick] = round(cents * 8192 / 200)
        events.extend((tick, BEND, value, 0) for tick, value in wheels.items())
        events.append((end, RESET, 0, 0))
    events.sort()
    return events
