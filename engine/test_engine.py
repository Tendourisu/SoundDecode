"""Self-contained signal tests. No recordings or library access."""

import json
from contextlib import redirect_stdout
from io import StringIO
from pathlib import Path
import tempfile
import unittest

import mido
import numpy as np
from scipy.io import wavfile

from analyze import analyze, decode
from features import describe, percussion
from score import RATE, harmony, monophonic, note, write_midi
from separate import STEMS, valid_model


def tone(midi, seconds=2):
    t = np.arange(round(seconds * RATE)) / RATE
    wave = np.sin(2 * np.pi * 440 * 2 ** ((midi - 69) / 12) * t)
    return wave.astype(np.float32) * 0.16


def clicks():
    t = np.arange(RATE * 8) / RATE % 0.5
    return (0.6 * np.sin(2 * np.pi * 70 * t) * np.exp(-45 * t)).astype(np.float32)


class SignalTests(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name)
        output = redirect_stdout(StringIO())
        output.__enter__()
        self.addCleanup(output.__exit__, None, None, None)

    def run_signal(self, audio, split=False):
        original = self.path / "试听信号.wav"
        wavfile.write(original, RATE, audio)
        analyze(original, self.path / "job", split)
        result = json.loads((self.path / "job/result.json").read_text(encoding="utf-8"))
        self.assertTrue((self.path / "job" / result["midiFile"]).is_file())
        for line in result["tracks"]:
            for item in line["notes"]:
                self.assertGreaterEqual(item["time"], 0)
                self.assertGreater(item["duration"], 0)
                self.assertLessEqual(item["time"] + item["duration"], result["duration"] + 0.001)
            if line["notes"]:
                midi = mido.MidiFile(self.path / "job" / line["midiFile"])
                pitches = [msg.note for msg in midi if msg.type == "note_on"]
                self.assertCountEqual(pitches, [n["midi"] for n in line["notes"]])
        return result

    def test_pitch_and_octaves(self):
        result = self.run_signal(np.r_[tone(69), np.zeros(RATE // 2, np.float32), tone(45)])
        tracks = {t["id"]: t["notes"] for t in result["tracks"]}
        self.assertIn(69, [n["midi"] for n in tracks["piano"]])
        self.assertIn(45, [n["midi"] for n in tracks["bass"]])
        self.assertAlmostEqual(tracks["bass"][0]["time"], 2.5, delta=0.05)
        self.assertEqual(len(result["features"]["waveform"]), 384)
        self.assertIsNone(result["key"])

    def test_hint_at_120_bpm(self):
        bpm, features, table = describe(clicks())
        self.assertAlmostEqual(bpm, 120, delta=1)
        self.assertGreater(features["beatConfidence"], 0.65)
        hits = percussion(table, 8, True)
        self.assertGreaterEqual(len([n for n in hits if n["midi"] == 36]), 15)

    def test_real_chord_with_and_without_pulse(self):
        triad = tone(60, 8) + tone(64, 8) + tone(67, 8)
        self.assertIsNone(describe(triad)[0])
        result = self.run_signal(triad + 0.25 * clicks())
        self.assertAlmostEqual(result["bpm"], 120, delta=0.5)
        self.assertEqual(result["key"], "C major")
        self.assertEqual([c["name"] for c in result["chords"]], ["C"])

    def test_triad_labels_and_no_guess_in_gap(self):
        line = [note(0, 1, pitch, 0.7) for pitch in (60, 64, 67)]
        line.extend(note(2, 1, pitch, 0.7) for pitch in (54, 57, 61))
        line.append(note(1, 1, 72, 0.9))
        _, _, chords = harmony([{"instrument": "piano", "notes": line}], 3, 120)
        self.assertEqual([c["name"] for c in chords], ["C", "F#m"])
        self.assertEqual([c["time"] for c in chords], [0, 2])

    def test_single_vocal_line_and_repeated_notes(self):
        voices = [note(0, 2, 60, 0.6), note(1, 0.5, 64, 0.8), note(2, 1, 60, 0.6)]
        line = monophonic(voices)
        self.assertEqual([v["midi"] for v in line], [60, 64, 60, 60])
        for a, b in zip(line, line[1:]):
            self.assertLessEqual(a["time"] + a["duration"], b["time"])

    def test_midi_channels_and_timing(self):
        path = self.path / "score.mid"
        write_midi(path, [dict(id=k, instrument=k, notes=[note(2, 1.1, midi, 0.7)])
                          for k, midi in [("drums", 36), ("piano", 60)]], 138.5)
        file = mido.MidiFile(path)
        self.assertEqual(file.type, 1)
        self.assertEqual([ev.channel for ev in file if ev.type == "note_on"], [9, 0])
        self.assertAlmostEqual(file.length, 3.1, delta=0.002)

    def test_silence(self):
        result = self.run_signal(np.zeros(4 * RATE, np.float32))
        self.assertIsNone(result["bpm"])
        self.assertIsNone(result["key"])
        self.assertEqual(result["chords"], [])
        self.assertFalse(any(t["notes"] for t in result["tracks"]))

    def test_reject_playlist(self):
        invalid = self.path / "list.wav"
        invalid.write_text("#EXTM3U\n#EXTINF:1,invalid\ninvalid.wav\n", encoding="utf-8")
        with self.assertRaises(ValueError):
            decode(invalid)

    @unittest.skipUnless(valid_model(), "HT-Demucs weights are optional")
    def test_four_real_wavs_across_chunk_boundary(self):
        data = clicks() + tone(45, 8) + tone(69, 8)
        result = self.run_signal(data, split=True)
        self.assertEqual([line["id"] for line in result["tracks"]], list(STEMS))
        reconstructed = np.zeros_like(data)
        for line in result["tracks"]:
            wav = self.path / "job" / line["audioFile"]
            rate, audio = wavfile.read(wav)
            self.assertEqual(rate, 44100)
            self.assertEqual(audio.shape, (44100 * 8, 2))
            reconstructed += decode(wav)
        self.assertLess(np.linalg.norm(reconstructed - data) / np.linalg.norm(data), 0.2)


if __name__ == "__main__":
    unittest.main()
