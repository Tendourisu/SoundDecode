"""Note inference, coarse harmonic analysis and DAW-compatible MIDI."""

from functools import lru_cache

import mido
import numpy as np
from scipy import ndimage, signal

from separate import PITCH_MODEL, env_threads, session, valid_pitch
from bend import BEND, CHANNELS, ON, RESET, plan

RATE = 22050
PITCHES = "C C# D D# E F F# G G# A A# B".split()


@lru_cache(maxsize=1)
def pitch_model():
    # Only the ONNX weights are used. Avoid importing the training stack.
    if not valid_pitch():
        raise ValueError("找不到 Basic Pitch 模型。请按 docs/engine.md 安装依赖。")
    return session(PITCH_MODEL, env_threads("SOUNDDECODE_BP_THREADS", 3))


def note(time, duration, midi, velocity):
    return dict(time=round(float(time), 4), duration=round(float(duration), 4),
                midi=int(midi), velocity=round(min(1.0, max(0.01, float(velocity))), 3))


def transcribe(audio, progress, limits=(21, 108)):
    """Keep interior Basic Pitch frames to prevent seam artefacts and tempo drift."""
    if np.max(np.abs(audio)) < 1e-4:
        return []
    model = pitch_model()
    hop, margin, frames, size = 256, 16, 140, 43844
    frame_count = (len(audio) + hop - 1) // hop
    activations = np.empty((frame_count, 88), np.float32)
    onsets = np.empty_like(activations)
    padded = np.pad(audio, (margin * hop, size))
    for first in range(0, frame_count, frames):
        last = min(frame_count, first + frames)
        block = padded[first * hop : first * hop + size]
        prediction, attack = model.run(
            ["StatefulPartitionedCall:1", "StatefulPartitionedCall:2"],
            {"serving_default_input_2:0": block[None, :, None]},
        )
        activations[first:last] = prediction[0, margin : margin + last - first]
        onsets[first:last] = attack[0, margin : margin + last - first]
        if first % (frames * 5) == 0:
            progress(last / frame_count)

    # Smooth short dips. Preserve note re-attacks even when the pitch sustains.
    dt = hop / RATE
    result = []
    for midi in range(limits[0], limits[1] + 1):
        strength = activations[:, midi - 21]
        onset = onsets[:, midi - 21]
        active = ndimage.binary_closing(np.pad(strength >= 0.29, 5), np.ones(5))[5:-5]
        start, end = np.flatnonzero(np.diff(np.r_[False, active, False])).reshape(-1, 2).T
        attacks = signal.find_peaks(onset, height=0.53, distance=9, prominence=0.13)[0]
        for a, b in zip(start, end):
            cuts = [a, *attacks[np.searchsorted(attacks, a + 8):np.searchsorted(attacks, b - 7)], b]
            for left, right in zip(cuts, cuts[1:]):
                if right - left < 8:
                    continue
                level = strength[left:right]
                if level.max() < 0.43 and onset[max(0, left - 3) : right].max() < 0.45:
                    continue
                length = min(len(audio) / RATE, right * dt) - left * dt
                result.append(note(left * dt, length, midi, level.mean()))
    return sorted(result, key=lambda n: (n["time"], n["midi"]))


def monophonic(notes):
    """Choose the strongest active vocal for each span, keeping repeated attacks."""
    edges = []
    for i, event in enumerate(notes):
        start = round(event["time"] * 10000)
        edges.append((start, True, i))
        edges.append((start + round(event["duration"] * 10000), False, i))
    active, spans, previous = set(), [], 0
    for tick, attack, i in sorted(edges):
        if tick > previous and active:
            best = max(active, key=lambda j: (notes[j]["velocity"], notes[j]["time"], j))
            if spans and spans[-1][0] == best and spans[-1][2] == previous:
                spans[-1][2] = tick
            else:
                spans.append([best, previous, tick])
        if attack:
            active.add(i)
        else:
            active.discard(i)
        previous = tick
    return [dict(notes[i], time=a / 10000, duration=(b - a) / 10000) for i, a, b in spans if b - a >= 700]


def harmony(tracks, duration, bpm):
    """Score major/minor triads in windows, and compare global key profiles."""
    window = 120 / bpm if bpm else 1.0
    histogram = np.zeros((int(np.ceil(duration / window)), 12))
    for track in tracks:
        if track["instrument"] == "drums":
            continue
        for event in track["notes"]:
            start = event["time"]
            end = min(duration, start + event["duration"])
            for i in range(int(start / window), min(len(histogram), int(end / window) + 1)):
                weight = max(0, min(end, (i + 1) * window) - max(start, i * window))
                histogram[i, event["midi"] % 12] += weight * event["velocity"]

    # Krumhansl–Kessler major and minor key profiles, in ascending pitch-class order.
    profiles = np.array([[6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88],
                         [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]])
    choices = [(root, mode) for root in range(12) for mode in range(2)]
    total = histogram.sum(axis=0)
    key, confidence = None, 0
    if np.count_nonzero(total > total.sum() * 0.02) >= 3 and np.std(total) > 1e-6:
        centered = total - total.mean()
        matrix = np.stack([np.roll(profiles[m], r) for r, m in choices])
        matrix -= matrix.mean(axis=1, keepdims=True)
        scores = matrix @ centered / (np.linalg.norm(centered) * np.linalg.norm(matrix, axis=1))
        root, mode = choices[np.argmax(scores)]
        if scores.max() >= 0.4:
            key = PITCHES[root] + (" minor" if mode else " major")
            margin = scores.max() - np.partition(scores, -2)[-2]
            confidence = round(float(min(1, scores.max() * (0.35 + min(0.65, 3 * margin)))), 3)
    chords = []
    triads = np.array([[(r + x) % 12 for x in (0, 4 - m, 7)] for r, m in choices])
    for i, row in enumerate(histogram):
        # Abstain on single notes, dyads, silence and harmonically diffuse frames.
        score = row[triads]
        coverage = score.sum(axis=1)
        best = np.argmax(coverage + 0.5 * score.min(axis=1))
        if coverage[best] < 0.66 * row.sum() or score[best].min() < max(0.02, 0.055 * row.sum()):
            continue
        root, mode = choices[best]
        name = PITCHES[root] + ("m" if mode else "")
        start, end = i * window, min(duration, (i + 1) * window)
        if chords and chords[-1]["name"] == name and abs(chords[-1]["time"] + chords[-1]["duration"] - start) < 0.001:
            chords[-1]["duration"] = round(end - chords[-1]["time"], 4)
        elif end > start + 0.01:
            chords.append(dict(name=name, time=round(start, 4), duration=round(end - start, 4)))
    return key, confidence, chords


def write_midi(path, tracks, bpm):
    """Use absolute seconds in the score, converting once to MIDI delta ticks."""
    file = mido.MidiFile(type=1, ticks_per_beat=480)
    tempo = mido.bpm2tempo(bpm or 120)
    clock = file.add_track()
    clock.append(mido.MetaMessage("set_tempo", tempo=tempo))
    ticks_per_sec = file.ticks_per_beat * 1_000_000 / tempo
    for line in tracks:
        if not line["notes"]:
            continue
        target = file.add_track(line["id"])
        channel, program = CHANNELS[line["id"] if line["id"] in CHANNELS else line["instrument"]]
        if program is not None:
            target.append(mido.Message("program_change", channel=channel, program=program))
        previous = 0
        for tick, order, value, pitch in plan(line, ticks_per_sec):
            if order in (BEND, RESET):
                target.append(mido.Message("pitchwheel", channel=channel, pitch=value, time=tick-previous))
            else:
                target.append(mido.Message("note_on" if order == ON else "note_off", channel=channel,
                                           note=pitch, velocity=value, time=tick - previous))
            previous = tick
    file.save(path)
