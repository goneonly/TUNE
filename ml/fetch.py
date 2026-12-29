"""Fetches a few pieces of the public ListenBrainz export (CC0) instead of all 111 GB.

Every piece holds whole listening histories, sorted by user and time. Run: python3 ml/fetch.py [pieces, default 4]
One request at a time, 1.1 s apart. A piece that is there already is not fetched again; a broken one goes on where it stopped.
"""
import sys
import time
import urllib.request
from pathlib import Path

DUMP = 'listenbrainz-dump-2852-20261215-000003-full'
URL = ('https://data.metabrainz.org/pub/musicbrainz/listenbrainz/fullexport/' + DUMP
       + '/listenbrainz-spark-dump-2852-20261215-000003-full.tar')
OUT = Path(__file__).parent / 'data' / 'raw'


def ask(first: int, last: int):
    time.sleep(1.1)
    request = urllib.request.Request(URL, headers={'User-Agent': 'tune/0.2', 'Range': f'bytes={first}-{last}'})
    reply = urllib.request.urlopen(request, timeout=60)
    if reply.status != 206:
        raise SystemExit('The server does not send parts any more.')
    return reply


def size_of(header: bytes) -> int:
    field = header[124:136]
    return int.from_bytes(field[1:], 'big') if field[0] & 128 else int(field.strip(b'\0 ') or b'0', 8)


def main(pieces: int) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    at = found = 0
    while found < pieces:
        header = ask(at, at + 511).read()
        name, size = header[:100].rstrip(b'\0').decode().split('/')[-1], size_of(header)
        start = at + 512
        at = start + (size + 511) // 512 * 512
        if not name.endswith('.parquet') or size < 1_000_000:
            continue
        found += 1
        done, part = OUT / name, OUT / (name + '.part')
        if done.exists() and done.stat().st_size == size:
            continue
        have = part.stat().st_size if part.exists() else 0
        while have < size:
            with ask(start + have, start + size - 1) as reply, part.open('ab') as file:
                while chunk := reply.read(1 << 20):
                    file.write(chunk)
            now = part.stat().st_size
            if now == have:
                raise SystemExit('Nothing came; try again later.')
            have = now
        part.rename(done)
        print(name, size, flush=True)


if __name__ == '__main__':
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 4)
