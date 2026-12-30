"""Candidates for the best known songs of Korean artists, of those that people search in Hangul, and of the best known others, from the listening pieces that are already here (scripts/collect-famous.ts asks for the rest).

Run: python3 ml/famous.py 0 12       pieces 0-11
Writes ml/data/korean/famous.json: artist -> up to CANDIDATES recording ids, those of most different people first. Only ids and no numbers of people.
"""
import json
import subprocess
import sys
from multiprocessing import Pool

import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from korean import FOLDER, korean_artists_of
from prepare import HERE, RAW

CANDIDATES = 150
WELL_KNOWN = 1000          # artists that most different people listen to
CANDIDATES_WELL_KNOWN = 40 # their songs: here the sample is large enough to trust


def searched() -> list[str]:
    """Names in the data source of the artists that people type in Hangul (server/search-intent.ts): some have no title in Hangul."""
    say = "import('./server/search-intent.ts').then((m) => console.log(JSON.stringify([...new Set(m.KOREAN_TO_ENGLISH.values())])))"
    return json.loads(subprocess.run(['node', '--disable-warning=ExperimentalWarning', '-e', say], cwd=HERE.parent, check=True, capture_output=True, text=True).stdout)


def named(job) -> set[str]:
    """The artists of exactly these names, where they are alone on a song."""
    n, names = job
    names, file, found = pa.array(names), pq.ParquetFile(RAW / f'{n}.parquet'), set()
    for group in range(file.num_row_groups):
        t = file.read_row_group(group, columns=['artist_name', 'artist_credit_mbids'])
        t = t.filter(pc.and_(pc.is_in(t['artist_name'], value_set=names), pc.fill_null(pc.equal(pc.list_value_length(t['artist_credit_mbids']), 1), False)))
        found |= set(pc.list_element(t['artist_credit_mbids'], 0).to_pylist())
    return found


def audience(n) -> pd.DataFrame:
    """Every person and first artist once."""
    file, parts = pq.ParquetFile(RAW / f'{n}.parquet'), []
    for group in range(file.num_row_groups):
        t = file.read_row_group(group, columns=['user_id', 'artist_credit_mbids'])
        t = t.filter(pc.fill_null(pc.greater(pc.list_value_length(t['artist_credit_mbids']), 0), False))
        t = pa.table({'who': t['user_id'], 'artist': pc.list_element(t['artist_credit_mbids'], 0)})
        parts.append(t.group_by(['who', 'artist'], use_threads=False).aggregate([]).to_pandas())
    return pd.concat(parts).drop_duplicates()


def listeners(job) -> pd.DataFrame:
    """Every person and song once, for the songs whose first artist is one of these."""
    n, artists = job
    artists, file, parts = pa.array(artists), pq.ParquetFile(RAW / f'{n}.parquet'), []
    for group in range(file.num_row_groups):
        t = file.read_row_group(group, columns=['user_id', 'recording_mbid', 'artist_credit_mbids'])
        t = t.filter(pc.and_(pc.is_valid(t['recording_mbid']), pc.fill_null(pc.greater(pc.list_value_length(t['artist_credit_mbids']), 0), False)))
        t = pa.table({'who': t['user_id'], 'song': t['recording_mbid'], 'artist': pc.list_element(t['artist_credit_mbids'], 0)})
        parts.append(t.filter(pc.is_in(t['artist'], value_set=artists)).to_pandas().drop_duplicates())
    return pd.concat(parts).drop_duplicates()


if __name__ == '__main__':
    pieces = range(int(sys.argv[1]), int(sys.argv[2]))
    with Pool(4) as pool:
        names = searched()
        artists = set(korean_artists_of(pool, pieces))
        artists = artists.union(*pool.map(named, [(n, names) for n in pieces], chunksize=1))
        crowd = pd.concat(pool.map(audience, pieces, chunksize=1)).drop_duplicates().groupby('artist').size()
        others = set(crowd.sort_index().sort_values(ascending=False, kind='stable').head(WELL_KNOWN).index) - artists
        artists = sorted(artists | others)
        all_ = pd.concat(pool.map(listeners, [(n, artists) for n in pieces], chunksize=1)).drop_duplicates()
    songs = all_.groupby(['artist', 'song'])['who'].nunique().rename('people').reset_index()
    songs = songs.sort_values(['people', 'song'], ascending=[False, True])
    out = {artist: [[song, int(people)] for song, people in rows[['song', 'people']].head(CANDIDATES_WELL_KNOWN if artist in others else CANDIDATES).values] for artist, rows in songs.groupby('artist', sort=True)}
    (FOLDER / 'famous.json').write_text(json.dumps(out))
    print(len(out), 'artists,', sum(map(len, out.values())), 'songs')
