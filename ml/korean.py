"""Counts who listens to Korean songs, piece by piece, to see whether there is enough to learn from (docs/impl/dl/korean.md).

Run: python3 ml/korean.py 0 12       pieces 0-11. Counted once; delete ml/data/korean to count again.
Who is Korean: the country in the sample archive is missing for many (aespa, NewJeans, IVE), so also the artists of the
Korean songs that TUNE ships, and artists with several titles in Hangul.
Writes ml/data/korean/<piece>.json: only counts and song ids, nothing about a single person.
"""
import json
import sys
from multiprocessing import Pool

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from prepare import AFTER_DAYS, BEFORE_DAYS, DAY, HANGUL, HERE, RAW, T_TEST, T_VAL, sample_info, seconds

FOLDER = HERE / 'data' / 'korean'
SHARES = (0.05, 0.2, 0.5)
MIN_LISTENS = 50
HANGUL_TITLES, HANGUL_SHARE = 3, 0.1     # of the different songs of an artist


SHIPPED = json.loads((HERE.parent / 'server' / 'data' / 'bootstrap.json').read_text())


def flags(column, test) -> np.ndarray:
    """test(dictionary) for every row, asked once per different value."""
    column = column.dictionary_encode().combine_chunks() if isinstance(column, pa.ChunkedArray) else column.dictionary_encode()
    column = column.chunk(0) if isinstance(column, pa.ChunkedArray) else column
    known = np.append(test(column.dictionary), False)
    return known[column.indices.fill_null(len(known) - 1).to_numpy(zero_copy_only=False)]


def titles(n: int) -> pd.DataFrame:
    """Per artist who is alone on a song: different songs, and those with Hangul in the title or the name."""
    file, parts = pq.ParquetFile(RAW / f'{n}.parquet'), []
    for group in range(file.num_row_groups):
        t = file.read_row_group(group, columns=['recording_mbid', 'recording_name', 'artist_name', 'artist_credit_mbids'])
        t = t.filter(pc.and_(pc.is_valid(t['recording_mbid']), pc.fill_null(pc.equal(pc.list_value_length(t['artist_credit_mbids']), 1), False)))
        t = pa.table({'song': t['recording_mbid'], 'title': t['recording_name'], 'name': t['artist_name'], 'artist': pc.list_element(t['artist_credit_mbids'], 0)})
        parts.append(t.group_by(['song', 'artist'], use_threads=False).aggregate([('title', 'min'), ('name', 'min')]).to_pandas())
    all_ = pd.concat(parts).drop_duplicates('song')
    all_['hangul'] = (all_['title_min'].fillna('') + ' ' + all_['name_min'].fillna('')).str.contains(HANGUL)
    return all_[['song', 'artist', 'hangul']]


def korean_artists_of(pool, pieces) -> list[str]:
    kept = FOLDER / f'artists-{pieces.start}-{pieces.stop}.json'
    if not kept.exists():
        all_ = pd.concat(pool.map(titles, pieces, chunksize=1)).drop_duplicates('song')
        by = all_.groupby('artist')['hangul'].agg(['size', 'sum'])
        by = by[(by['sum'] >= HANGUL_TITLES) & (by['sum'] >= HANGUL_SHARE * by['size'])]
        sample = {id_ for id_, a in sample_info(None)['artists'].items() if a.get('code') == 'KOR' or a.get('area') in ('South Korea', 'Seoul')}
        shipped = {a['id'] for s in SHIPPED['songs'] if s.get('region') == 'KR' for a in s['artists'][:1]}
        print('Korean artists: sample', len(sample), 'shipped', len(shipped), 'by titles', len(by), 'shipped ones found by titles', len(shipped & set(by.index)))
        kept.write_text(json.dumps(sorted(sample | shipped | set(by.index))))
    return json.loads(kept.read_text())


def count(job) -> dict:
    n, korean_artists = job
    kept = FOLDER / f'{n}.json'
    if kept.exists():
        return json.loads(kept.read_text())
    korean_artists = pa.array(korean_artists)
    hangul = lambda values: pc.match_substring_regex(values, HANGUL).fill_null(False).to_numpy(zero_copy_only=False)
    file, parts = pq.ParquetFile(RAW / f'{n}.parquet'), []
    for group in range(file.num_row_groups):
        t = file.read_row_group(group, columns=['user_id', 'listened_at', 'recording_mbid', 'recording_name', 'artist_name', 'artist_credit_mbids'])
        t = t.filter(pc.is_valid(t['recording_mbid']))
        credits = t['artist_credit_mbids'].combine_chunks()
        credits = credits.chunk(0) if isinstance(credits, pa.ChunkedArray) else credits
        rows = pc.list_parent_indices(credits).to_numpy(zero_copy_only=False)
        theirs = np.zeros(len(t), bool)
        theirs[rows[pc.is_in(pc.list_flatten(credits), value_set=korean_artists).to_numpy(zero_copy_only=False)]] = True
        parts.append(pd.DataFrame({
            'who': t['user_id'].to_numpy(), 'when': t['listened_at'].cast(pa.timestamp('s'), safe=False).cast(pa.int64()).to_numpy(),
            'song': t['recording_mbid'].to_numpy(),
            'kr': theirs | flags(t['recording_name'], hangul) | flags(t['artist_name'], hangul)}))
    all_ = pd.concat(parts, ignore_index=True)
    before = all_[all_['when'] < seconds(T_VAL)]
    people = before.groupby('who')['kr'].agg(['size', 'sum'])
    people = people[people['size'] >= MIN_LISTENS]
    share = people['sum'] / people['size']
    active = {}
    for cut in (T_VAL, T_TEST):
        at = seconds(cut)
        near = all_[(all_['when'] >= at - BEFORE_DAYS * DAY) & (all_['when'] < at + AFTER_DAYS * DAY)]
        sides = [set(near.loc[near['when'] < at, 'who']), set(near.loc[near['when'] >= at, 'who'])]
        active[cut] = sides[0] & sides[1]
    korean = before[before['kr']]
    songs = korean.groupby('song')['who'].nunique()
    out = {
        'people': int(len(people)), 'listens': int(len(before)), 'koreanListens': int(len(korean)), 'any': int((people['sum'] > 0).sum()),
        'share': {str(s): int((share >= s).sum()) for s in SHARES},
        'activeShare': {cut: {str(s): int(share[share >= s].index.isin(list(ids)).sum()) for s in SHARES} for cut, ids in active.items()},
        'songs': {str(k): int(v) for k, v in songs.items()},
    }
    kept.write_text(json.dumps(out))
    return out


if __name__ == '__main__':
    FOLDER.mkdir(parents=True, exist_ok=True)
    pieces = range(int(sys.argv[1]), int(sys.argv[2]))
    with Pool(3) as pool:
        artists = korean_artists_of(pool, pieces)
        found = pool.map(count, [(n, artists) for n in pieces], chunksize=1)
    ours = {s['id'] for s in SHIPPED['songs'] if s.get('region') == 'KR'}
    print('shipped Korean songs', len(ours))
    total = {}
    for n, f in zip(pieces, found):
        for id_, k in f['songs'].items():
            total[id_] = total.get(id_, 0) + k
        enough = lambda k: sum(v >= k for v in total.values())
        mine = lambda k: sum(total.get(i, 0) >= k for i in ours)
        print(n, {k: v for k, v in f.items() if k != 'songs'}, '| so far: Korean songs with 3+/5+ people', enough(3), enough(5), 'shipped ones', mine(3), mine(5), flush=True)
