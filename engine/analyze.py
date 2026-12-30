"""Local audio -> result.json, MIDI tracks and optional separated WAVs."""

import argparse
import json
import os
from pathlib import Path
import shutil
import subprocess
import sys

import numpy as np

from features import describe, percussion, spectrum
from score import RATE, harmony, monophonic, transcribe, write_midi
from separate import STEMS, separate

NAMES = {"vocals": "人声", "drums": "鼓组", "bass": "贝斯", "other": "其他伴奏", "piano": "中高音区"}
FORMATS = "wav,mp3,flac,aac,ogg,ape,aiff,mov,mp4,m4a,3gp,3g2,mj2,matroska,webm,asf,wv"
MAX_SECONDS = 900


def progress(percent, stage):
    print(json.dumps({"progress": round(percent), "stage": stage}, ensure_ascii=False), flush=True)


def decode(path, stereo=False):
    if not path.is_file():
        raise ValueError("音频文件不存在。")
    channels = 2 if stereo else 1
    # The input is one already-open descriptor. Even embedded references cannot
    # open file: or network URLs. fd: keeps seeking enabled for M4A containers.
    command = [os.environ.get("FFMPEG_PATH", "ffmpeg"), "-v", "error", "-nostdin",
               "-protocol_whitelist", "fd", "-format_whitelist", FORMATS, "-i", "fd:",
               "-t", str(MAX_SECONDS + 1),
               "-map", "0:a:0", "-ac", str(channels), "-ar", str(RATE * channels), "-f", "f32le", "pipe:1"]
    try:
        with path.open("rb") as source:
            proc = subprocess.run(command, stdin=source, capture_output=True, timeout=180)
    except FileNotFoundError as error:
        raise ValueError("找不到 FFmpeg，请安装并加入 PATH。") from error
    except subprocess.TimeoutExpired as error:
        raise ValueError("音频解码超时。") from error
    data = np.frombuffer(proc.stdout, "<f4")
    if proc.returncode or not len(data):
        raise ValueError("无法解码。请提供可直接播放的本地 WAV、FLAC、MP3、M4A 或 Ogg 文件。")
    duration = len(data) / (RATE * channels ** 2)
    if duration > MAX_SECONDS:
        raise ValueError("单次分析最多支持 15 分钟音频。请分段后导入。")
    if duration < 0.25:
        raise ValueError("音频过短，请提供至少 0.25 秒的录音。")
    if not np.isfinite(data).all() or np.abs(data).max() > 128:
        raise ValueError("音频包含异常采样值。")
    return data.reshape(-1, 2) if stereo else data


def analyze(path, out, split=False):
    out.mkdir(parents=True, exist_ok=True)
    progress(1, "读取本地音频")
    audio = decode(path)
    duration = len(audio) / RATE
    # Four 16-bit stereo WAVs, plus headroom for JSON and MIDI.
    stem_bytes = int(duration * 44100 * 2 * 2 * len(STEMS)) if split else 0
    if shutil.disk_usage(out).free < stem_bytes + 32 * 1024 * 1024:
        raise ValueError("可用磁盘空间不足，请腾出空间后重新分析。")
    progress(4, "分析节拍与频谱")
    bpm, features, table = describe(audio)
    tracks, warnings = [], []

    def add(key, notes):
        name = NAMES[key] if split else {"bass": "低音区", "drums": "打击乐候选", "piano": "中高音区"}[key]
        line = dict(id=key, name=name, instrument=key, notes=notes)
        if split:
            line["audioFile"] = key + ".wav"
        if notes:
            line["midiFile"] = key + ".mid"
            write_midi(out / line["midiFile"], [line], bpm)
        tracks.append(line)

    if split:
        progress(8, "分离人声、鼓组、贝斯和其他伴奏")
        separate(decode(path, stereo=True), out, lambda part: progress(8 + part * 58, "分离四个声部"))
        for i, key in enumerate(STEMS):
            begin = 66 + i * 7
            stage = "转写" + NAMES[key]
            progress(begin, stage)
            stem = decode(out / (key + ".wav"))
            energy_ratio = np.mean(stem ** 2) / max(1e-12, np.mean(audio ** 2))
            if energy_ratio < 1e-4:
                notes = []
            elif key == "drums":
                notes = percussion(spectrum(stem)[0], duration, True)
            else:
                limits = {"bass": (21, 72), "vocals": (35, 96), "other": (21, 108)}[key]
                notes = transcribe(stem, lambda part: progress(begin + part * 7, stage), limits)
                if key == "vocals":
                    notes = monophonic(notes)
            add(key, notes)
        warnings.append("HT-Demucs 估计的四个声部可能串音。人声 MIDI 在重叠时只保留较强的单音，需校对和补填歌词。")
    else:
        progress(10, "转写混音中的音符")
        notes = transcribe(audio, lambda part: progress(10 + part * 82, "转写混音中的音符"))
        add("piano", [n for n in notes if n["midi"] >= 48])
        add("bass", [n for n in notes if n["midi"] < 48])
        add("drums", percussion(table, duration, False))
        warnings.append("快速分析按 C3 划分音区，无法据此确认乐器。需要独立人声或伴奏音频时请选择四轨分离。")
    progress(95, "推断和声并导出 MIDI")
    key, features["keyConfidence"], chords = harmony(tracks, duration, bpm)
    warnings.append("音符由 Basic Pitch 推断。鼓点按瞬态频段粗分，和弦只匹配大、小三和弦，需对照原曲校正。")
    if not bpm:
        warnings.append("未检出稳定速度，MIDI 按 120 BPM 标记时间，保留原始秒数。")
    if not any(t["notes"] for t in tracks):
        warnings.append("未检出可靠音符，MIDI 仅含速度标记。")
    result = dict(duration=round(duration, 4), bpm=bpm, key=key, tracks=tracks, chords=chords,
                  midiFile="score.mid", features=features, warnings=warnings,
                  mode="separate" if split else "quick")
    write_midi(out / "score.mid", tracks, bpm)
    tmp = out / "result.tmp"
    tmp.write_text(json.dumps(result, ensure_ascii=False, allow_nan=False), encoding="utf-8")
    tmp.replace(out / "result.json")
    progress(100, "分析完成")
    return result


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    sys.stderr.reconfigure(encoding="utf-8")
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", required=True, type=Path)
    parser.add_argument("--out", required=True, type=Path)
    parser.add_argument("--separate", action="store_true")
    args = parser.parse_args()
    try:
        analyze(args.input, args.out, args.separate)
    except (OSError, ValueError) as exc:
        sys.exit(str(exc))
