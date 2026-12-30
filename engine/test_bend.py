"""Synthetic MIDI and PCM fixtures. Tests need no song recordings."""

import json
from pathlib import Path
import tempfile
import unittest
import wave

import mido

from bend import plan
from fl_export import inspect, instructions
from score import write_midi


class BendTest(unittest.TestCase):
    def project(self, root, five):
        names = (
            ["drums", "bass", "piano", "other", "vocals"]
            if five
            else ["drums", "bass", "other", "vocals"]
        )
        tracks = []
        for name in names:
            n = dict(time=0, duration=0.5, midi=64, velocity=0.5)
            notes = [n]
            if name == "vocals" and five:
                n["bend"] = [[0, -100], [0.5, 50], [1, 100]]
                notes.append(
                    dict(time=0.5, duration=0.5, midi=65, velocity=1, bend=[[0, 190]])
                )
            line = dict(id=name, instrument=name, notes=notes)
            tracks.append(line)
            write_midi(root / (name + ".mid"), [line], 120)
            with wave.open(str(root / (name + ".wav")), "wb") as stream:
                stream.setparams((2, 2, 44100, 0, "NONE", "not compressed"))
                stream.writeframes(b"\0" * 44100 * 4)
        write_midi(root / "score.mid", tracks, 120)
        (root / "original.wav").write_bytes((root / "bass.wav").read_bytes())
        job = dict(
            id="test",
            status="done",
            title="test",
            artist="test",
            separate=True,
            originalFile="original.wav",
        )
        (root / "job.json").write_text(json.dumps(job))
        (root / "result.json").write_text(
            json.dumps(
                dict(
                    mode="separate",
                    bpm=120,
                    duration=1,
                    tracks=tracks,
                    originalFile="original.wav",
                )
            )
        )

    def test_five_and_legacy(self):
        for five in [False, True]:
            with tempfile.TemporaryDirectory() as d:
                root = Path(d)
                self.project(root, five)
                info, _ = inspect(root)
                self.assertEqual(
                    [t["channel"] for t in info["tracks"]],
                    [10, 2, 1, 3, 4] if five else [10, 2, 3, 4],
                )
                self.assertEqual(
                    "Pitch Bend" in instructions(info).decode("utf-8-sig"), five
                )
                if not five:
                    continue
                midi = mido.MidiFile(root / "vocals.mid")
                events = []
                tick = 0
                for msg in midi.tracks[1]:
                    tick += msg.time
                    if msg.type in ("note_on", "note_off", "pitchwheel"):
                        self.assertEqual(msg.channel, 3)
                        events.append((tick, msg.type, getattr(msg, "pitch", None)))
                self.assertEqual(
                    events,
                    [
                        (0, "pitchwheel", -4096),
                        (0, "note_on", None),
                        (240, "pitchwheel", 2048),
                        (479, "pitchwheel", 4096),
                        (480, "note_off", None),
                        (480, "pitchwheel", 0),
                        (480, "pitchwheel", 7782),
                        (480, "note_on", None),
                        (960, "note_off", None),
                        (960, "pitchwheel", 0),
                    ],
                )
                next(m for m in midi.tracks[1] if m.type == "pitchwheel").pitch += 1
                midi.save(root / "vocals.mid")
                with self.assertRaisesRegex(ValueError, "弯音"):
                    inspect(root)

    def test_double_no_wav(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            self.project(root, True)
            data = json.loads((root / "result.json").read_text())
            line = dict(
                id="double",
                instrument="vocals",
                name="低声部",
                notes=[
                    dict(
                        time=0,
                        duration=0.5,
                        midi=52,
                        velocity=0.65,
                        bend=[[0, 50], [0.7, -50]],
                    )
                ],
            )
            data["tracks"].append(line)
            (root / "result.json").write_text(json.dumps(data))
            write_midi(root / "score.mid", data["tracks"], 120)
            write_midi(root / "double.mid", [line], 120)
            info, _ = inspect(root)
            self.assertIn("double.mid", info["files"])
            self.assertNotIn("double.wav", info["files"])
            self.assertEqual(info["tracks"][-1]["channel"], 5)
            self.assertIn("低声部", instructions(info).decode("utf-8-sig"))
            msgs = mido.MidiFile(root / "double.mid").tracks[1]
            self.assertEqual(
                [(m.channel, m.pitch) for m in msgs if m.type == "pitchwheel"],
                [(4, 2048), (4, -2048), (4, 0)],
            )
            self.assertEqual(
                [m.program for m in msgs if m.type == "program_change"], [53]
            )

    def test_invalid_curve(self):
        for bend in ([[0, -191]], [[1.01, 0]], [[0.9, 0], [0.5, 0]]):
            with self.assertRaises(ValueError):
                plan(
                    dict(
                        id="vocals",
                        notes=[
                            dict(time=0, duration=1, velocity=0.4, midi=60, bend=bend)
                        ],
                    ),
                    960,
                )
