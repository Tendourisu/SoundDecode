"""Stream a local stereo mix through the four-source HT-Demucs ONNX model."""

import hashlib
import os
import wave
from contextlib import ExitStack
from functools import lru_cache
from pathlib import Path

import numpy as np
import onnxruntime as ort


MODEL = Path(__file__).resolve().parent / "models" / "htdemucs.onnx"
PITCH_MODEL = MODEL.with_name("nmp.onnx")
SHA256 = "d05c269d0178d2a72ad484b10b11dd370193fc923201c3b27a99f848745db70a"
STEMS = ("drums", "bass", "other", "vocals")
CHUNK = 343980
OVERLAP = CHUNK // 4
STRIDE = CHUNK - OVERLAP


def valid_pitch():
    return (PITCH_MODEL.is_file() and PITCH_MODEL.stat().st_size == 230444
            and hashlib.sha256(PITCH_MODEL.read_bytes()).hexdigest()
            == "2c3c1d144bfa61ad236e92e169c13535c880469a12a047d4e73451f2c059a0ec")


def valid_model(path=MODEL):
    if not path.is_file() or path.stat().st_size != 165612636:
        return False
    with path.open("rb") as fp:
        return hashlib.file_digest(fp, "sha256").hexdigest() == SHA256


def env_threads(name, default):
    raw = os.environ.get(name, "").strip()
    if not raw:
        return default
    try:
        value = int(raw)
    except ValueError:
        return default
    return max(1, value)


@lru_cache(maxsize=2)
def session(path, threads):
    options = ort.SessionOptions()
    options.intra_op_num_threads = min(threads, os.cpu_count() or 1)
    options.inter_op_num_threads = 1
    options.log_severity_level = 3
    providers = ["CPUExecutionProvider"]
    if path == MODEL and os.environ.get("SOUNDDECODE_CUDA") == "1":
        if hasattr(ort, "preload_dlls"):
            ort.preload_dlls(directory="")
        providers.insert(0, ("CUDAExecutionProvider", {"cudnn_conv_algo_search": "HEURISTIC",
                                                        "arena_extend_strategy": "kSameAsRequested"}))
    model = ort.InferenceSession(str(path), options, providers=providers)
    if len(providers) > 1 and "CUDAExecutionProvider" not in model.get_providers():
        raise RuntimeError("CUDA session unavailable")
    return model


def separate(stereo, out, progress):
    """Write PCM stems sequentially, retaining just the tail for crossfades."""
    if not valid_model():
        raise ValueError("缺少完整的 HT-Demucs 模型。请按 docs/engine.md 安装模型，或使用快速分析。")
    model = session(MODEL, env_threads("SOUNDDECODE_DEMUCS_THREADS", 6))
    crossfade = np.linspace(0, 1, OVERLAP, dtype=np.float32)
    tail = None
    with ExitStack() as files:
        writers = []
        for name in STEMS:
            writer = files.enter_context(wave.open(str(out / (name + ".wav")), "wb"))
            writer.setparams((2, 2, 44100, 0, "NONE", "not compressed"))
            writers.append(writer)

        for start in range(0, len(stereo), STRIDE):
            n = min(CHUNK, len(stereo) - start)
            block = np.zeros((1, 2, CHUNK), np.float32)
            block[0, :, :n] = stereo[start : start + n].T
            stems = model.run(["stems"], {"mix": block})[0][0]
            if not np.isfinite(stems).all():
                raise ValueError("分轨模型遇到异常数据，请检查原始音频。")
            if tail is not None:
                stems[:, :, :OVERLAP] *= crossfade
                stems[:, :, :OVERLAP] += tail
            last = start + n == len(stereo)
            length = n if last else STRIDE
            for stream, source in zip(writers, stems):
                pcm = np.clip(source[:, :length].T * 32768, -32768, 32767).astype("<i2")
                stream.writeframesraw(pcm.tobytes())
            progress((start + length) / len(stereo))
            if last:
                break
            tail = stems[:, :, STRIDE:] * (1 - crossfade)
