"""Prepare portable FL Studio archives from checked local deliverables."""
from pathlib import Path
import hashlib
import json
import re
import shutil
import sys
import zipfile

root = Path(__file__).resolve().parents[1]
source = root / 'output' / '前10首 - 第三版'
dest = root / '.data' / 'pages-packages'


def public_record(src, name):
    record = json.loads(src.read(name))
    if name == 'manifest.json':
        record.pop('jobId', None)
    else:
        record['renderConfig']['destination'] = ''
    return json.dumps(record, ensure_ascii=False, separators=(',', ':')).encode()


def matches(src, path):
    if not path.exists():
        return False
    with zipfile.ZipFile(path) as check:
        if check.namelist() != src.namelist() or check.testzip() is not None:
            return False
        for name in src.namelist():
            if name in ('manifest.json', 'vocals.svp'):
                if check.read(name) != public_record(src, name):
                    return False
            elif check.getinfo(name).CRC != src.getinfo(name).CRC:
                return False
    return True


def build(n):
    number = f'{n:02}'
    original, = source.glob(f'{number}. *.zip')
    target = dest / f'SoundDecode-{number}.zip'
    suffix = target.with_suffix('.building')
    allowed = re.compile(r'^(?:reference\.wav|FL-Studio\.txt|manifest\.json|original\.(?:mp3|m4a)|(?:bass|piano|drums|other|vocals)\.(?:wav|mid)|(?:arrangement|backing|remix|teto)\.wav|(?:score|double)\.mid|vocals\.svp|lyrics\.lrc)$')
    with zipfile.ZipFile(original) as src:
        assert len(src.namelist()) == len(set(src.namelist()))
        assert all(allowed.fullmatch(name) for name in src.namelist())
        assert {'score.mid','reference.wav','FL-Studio.txt','manifest.json'} <= set(src.namelist())
        if not matches(src, target):
            with zipfile.ZipFile(suffix,'w',compression=zipfile.ZIP_DEFLATED,compresslevel=2) as out:
                for name in src.namelist():
                    if name in ('manifest.json','vocals.svp'):
                        out.writestr(name, public_record(src, name))
                    else:
                        with src.open(name) as reader,out.open(name,'w') as writer:
                            shutil.copyfileobj(reader,writer,1024*1024)
            assert matches(src, suffix)
            suffix.replace(target)
    digest = hashlib.sha256()
    with target.open('rb') as stream:
        for block in iter(lambda: stream.read(1024*1024), b''):
            digest.update(block)
    print(number, target.stat().st_size, digest.hexdigest(), flush=True)


if __name__ == '__main__':
    dest.mkdir(exist_ok=True,parents=True)
    for index in list(map(int,sys.argv[1:])) or [8,5,3,7,10,1,9,6,4,2]:
        assert 1 <= index <= 10
        build(index)
