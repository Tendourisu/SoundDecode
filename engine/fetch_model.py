"""Fetch exact, verified Basic Pitch and HT-Demucs weights during setup."""

import argparse
import hashlib
import io
import zipfile
from concurrent.futures import ThreadPoolExecutor
from urllib.request import Request, urlopen

from separate import MODEL, PITCH_MODEL, valid_model, valid_pitch

FILE = "StemSplitio/htdemucs-onnx/resolve/d54ed9eb60e258ea82131c6ee14578628816456a/htdemucs_fp16weights.onnx"
SIZE = 165612636
BLOCK = 4 * 1024 * 1024
WHEEL = ("https://files.pythonhosted.org/packages/99/0e/"
         "3a36d22562daeb0ae3c78ac78da3f8dba96543c5576ed57d4acb8ddbab5b/"
         "basic_pitch-0.4.0-py2.py3-none-any.whl")


def fetch_pitch():
    if valid_pitch():
        return
    with urlopen(WHEEL, timeout=45) as response:
        data = response.read(758280)
    if hashlib.sha256(data).hexdigest() != "738adb503aae7fdfc7d1e1511aa0ce35052315f260a19531ef4c356708425db0":
        raise SystemExit("Basic Pitch wheel SHA-256 mismatch")
    with zipfile.ZipFile(io.BytesIO(data)) as wheel:
        for name in ("LICENSE", "NOTICE"):
            (MODEL.parent / ("BasicPitch-" + name)).write_bytes(wheel.read("basic_pitch-0.4.0.dist-info/" + name))
        PITCH_MODEL.write_bytes(wheel.read("basic_pitch/saved_models/icassp_2022/nmp.onnx"))
    if not valid_pitch():
        raise SystemExit("Basic Pitch ONNX SHA-256 mismatch")


def download(url, start):
    end = min(start + BLOCK, SIZE) - 1
    dest = MODEL.with_suffix(f".{start}.part")
    if dest.exists() and dest.stat().st_size == end - start + 1:
        return dest
    request = Request(url, headers={"Range": f"bytes={start}-{end}"})
    for attempt in range(3):
        try:
            with urlopen(request, timeout=60) as data:
                if data.headers.get("Content-Range") != f"bytes {start}-{end}/{SIZE}":
                    raise OSError("下载源未支持分段读取。")
                payload = data.read(end - start + 1)
                if len(payload) != end - start + 1:
                    raise OSError("下载中断。")
                dest.write_bytes(payload)
                print(f"Block {start // BLOCK + 1} ready", flush=True)
                return dest
        except OSError:
            if attempt == 2:
                raise


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--mirror", action="store_true", help="Use hf-mirror.com")
    parser.add_argument("--quick-only", action="store_true", help="Skip HT-Demucs")
    args = parser.parse_args()
    MODEL.parent.mkdir(parents=True, exist_ok=True)
    fetch_pitch()
    print("Basic Pitch ready")
    if args.quick_only:
        raise SystemExit(0)
    if valid_model():
        print("HT-Demucs ready")
        raise SystemExit(0)
    source = ("https://hf-mirror.com/" if args.mirror else "https://huggingface.co/") + FILE
    with ThreadPoolExecutor(max_workers=6) as pool:
        parts = list(pool.map(lambda start: download(source, start), range(0, SIZE, BLOCK)))
    tmp = MODEL.with_suffix(".tmp")
    with tmp.open("wb") as fp:
        for part in parts:
            fp.write(part.read_bytes())
    for part in parts:
        part.unlink()
    if not valid_model(tmp):
        tmp.unlink()
        raise SystemExit("SHA-256 mismatch")
    tmp.replace(MODEL)
    print("HT-Demucs ready")
