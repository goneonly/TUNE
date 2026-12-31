"""Candidates for the best known songs of Korean artists, of those that people search in Hangul, and of the best known others, from the listening pieces that are already here (scripts/collect-famous.ts asks for the rest).

Run: python3 ml/famous.py 0 12       pieces 0-11
Korean are the artists that ml/korean.py finds and, once scripts/collect-famous.ts has asked where the others are from (famous-artists.jsonl), those from Korea:
titles in Hangul do not tell them all (Silica Gel, Colde and wave to earth have next to none). So it is run once before that and once after.
Writes ml/data/korean/famous.json: artist -> up to CANDIDATES recording ids, those of most different people first, with the number of these people, and
famous-korean.json: which of the artists are Korean; famous-unplaced.json: a song of every other artist that a few people listen to, to ask by. Nothing
about a single person.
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

KOREA = ('South Korea', 'Seoul', 'Busan', 'Incheon', 'Daegu', 'Daejeon', 'Gwangju')
CANDIDATES = 150
WELL_KNOWN = 1000          # artists that most different people listen to
# Where an artist is from is asked when it has so many people, and such a share of them listens to at least so many Korean artists: 11,000 instead of 130,000.
# Say Sue Me, whom others like as well, has 0.35, Silica Gel 0.67, DPR LIVE 0.84.
ASK_FROM, ASK_SHARE, KOREAN_LISTENER = 10, 0.35, 20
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


def placed() -> dict[str, str | None]:
    """Where the artists are from that were asked for already."""
    kept = FOLDER / 'famous-artists.jsonl'
    return dict(json.loads(line) for line in kept.read_text().splitlines() if line) if kept.exists() else {}


def a_song(job) -> dict[str, str]:
    """One song of each of these artists, first in the alphabet of the ids."""
    n, artists = job
    artists, file, found = pa.array(artists), pq.ParquetFile(RAW / f'{n}.parquet'), {}
    for group in range(file.num_row_groups):
        t = file.read_row_group(group, columns=['recording_mbid', 'artist_credit_mbids'])
        t = t.filter(pc.and_(pc.is_valid(t['recording_mbid']), pc.fill_null(pc.greater(pc.list_value_length(t['artist_credit_mbids']), 0), False)))
        t = pa.table({'song': t['recording_mbid'], 'artist': pc.list_element(t['artist_credit_mbids'], 0)})
        t = t.filter(pc.is_in(t['artist'], value_set=artists)).group_by('artist', use_threads=False).aggregate([('song', 'min')])
        for artist, song in zip(t['artist'].to_pylist(), t['song_min'].to_pylist()):
            found[artist] = min(song, found.get(artist, song))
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
    from_ = placed()
    with Pool(4) as pool:
        names = searched()
        artists = set(korean_artists_of(pool, pieces))
        artists = artists.union(*pool.map(named, [(n, names) for n in pieces], chunksize=1))
        heard = pd.concat(pool.map(audience, pieces, chunksize=1)).drop_duplicates()
        crowd = heard.groupby('artist').size()
        # The well-known others are chosen first, so that more Korean artists take no place from them.
        others = set(crowd.sort_index().sort_values(ascending=False, kind='stable').head(WELL_KNOWN).index) - artists
        korean = set(korean_artists_of(pool, pieces)) | {artist for artist, area in from_.items() if area in KOREA}
        artists = sorted(artists | others | korean)
        all_ = pd.concat(pool.map(listeners, [(n, artists) for n in pieces], chunksize=1)).drop_duplicates()
        of_korean = heard[heard['artist'].isin(korean)].groupby('who').size()
        theirs = heard[heard['who'].isin(of_korean[of_korean >= KOREAN_LISTENER].index)].groupby('artist').size().reindex(crowd.index, fill_value=0)
        unplaced = sorted(set(crowd[(crowd >= ASK_FROM) & (theirs / crowd >= ASK_SHARE)].index) - korean - set(from_))
        asked = {}
        for found in pool.imap(a_song, [(n, unplaced) for n in pieces], chunksize=1):
            asked = {**found, **asked}
    songs = all_.groupby(['artist', 'song'])['who'].nunique().rename('people').reset_index()
    songs = songs.sort_values(['people', 'song'], ascending=[False, True])
    out = {artist: [[song, int(people)] for song, people in rows[['song', 'people']].head(CANDIDATES_WELL_KNOWN if artist in others else CANDIDATES).values] for artist, rows in songs.groupby('artist', sort=True)}
    (FOLDER / 'famous.json').write_text(json.dumps(out))
    (FOLDER / 'famous-korean.json').write_text(json.dumps(sorted(korean & set(out))))
    (FOLDER / 'famous-unplaced.json').write_text(json.dumps(asked))
    print(len(asked), 'artists to ask for,', len(korean), 'Korean')
    print(len(out), 'artists,', sum(map(len, out.values())), 'songs')
