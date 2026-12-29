"""Checks the files in ml/data/out against docs/impl/dl/contract.md and prints neighbours for a human to judge.

Run: python3 ml/check.py [--data-only]
It goes back to the raw pieces for a few people, so a mistake in prepare.py does not hide itself.
"""
import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

HERE = Path(__file__).parent
OUT, WORK, RAW = HERE / 'data' / 'out', HERE / 'data' / 'work', HERE / 'data' / 'raw'
UUID = re.compile(r'[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}')
WELL_KNOWN = [('Radiohead', 'Karma Police'), ('Daft Punk', 'Get Lucky'), ('Nirvana', 'Smells Like Teen Spirit'), ('Taylor Swift', 'Cruel Summer'),
              ('BTS', 'Dynamite'), ('IU', None), ('aespa', None), ('NewJeans', None), ('TWICE', None), ('Red Velvet', None)]
bad = 0


def rule(name: str, ok, note='') -> None:
    global bad
    bad += not ok
    print('ok  ' if ok else 'BAD ', name, note, flush=True)


def lines(path: Path):
    return [json.loads(line) for line in path.open(encoding='utf-8')]


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument('--data-only', action='store_true')
    args = parser.parse_args()
    meta = json.loads((OUT / 'meta.json').read_text())
    songs, lists, cases = (lines(OUT / f'{n}.jsonl') for n in ('songs', 'lists', 'cases'))
    heard = {r['case']: set(r['heard']) for r in lines(WORK / 'heard.jsonl')}
    ids = [s['id'] for s in songs]
    place = {id_: i for i, id_ in enumerate(ids)}
    cut_of = {'val': int(pd.Timestamp(meta['tVal']).timestamp()), 'test': int(pd.Timestamp(meta['tTest']).timestamp())}

    # ---- Songs and lists
    rule('song keys', all(set(s) == {'id', 'title', 'artist', 'artists', 'tags', 'region', 'releaseDate', 'listens', 'users'} for s in songs))
    rule('song ids are lower case UUIDs, rising, once each', all(UUID.fullmatch(i) for i in ids) and all(a < b for a, b in zip(ids, ids[1:])))
    rule('at most 60,000 songs', len(songs) <= 60_000, len(songs))
    rule('5 people, or 3 for a Korean song', all(s['users'] >= (3 if s['region'] == 'KR' else 5) for s in songs))
    rule('lists follow songs.jsonl', [r['id'] for r in lists] == ids)
    rule('lists: known songs, not itself, falling, at most 100', all(
        len(r['similar']) <= 100 and all(o in place and o != r['id'] for o, _ in r['similar'])
        and all(a[1] >= b[1] for a, b in zip(r['similar'], r['similar'][1:])) for r in lists))

    # ---- Cases
    people = np.load(WORK / 'cases-people.npz')['person']
    split = np.array([c['split'] for c in cases])
    rule('nobody is in both splits or in two cases', len(people) == len(cases) == len(set(people.tolist())))
    rule('at most 2,000 cases each', max(Counter(split).values()) <= 2000, dict(Counter(split)))
    rule('case keys', all(set(c) == {'case', 'split', 'history', 'targets', 'kr'} for c in cases))
    rule('history 20..100, known songs, no repeats in a row', all(
        20 <= len(c['history']) <= 100 and all(h in place for h in c['history']) and all(a != b for a, b in zip(c['history'], c['history'][1:])) for c in cases))
    rule('5 targets or more, known songs, once each', all(len(c['targets']) >= 5 == len(set(c['targets'][:5])) and len(set(c['targets'])) == len(c['targets']) and all(t in place for t in c['targets']) for c in cases))
    rule('no target heard before the cut', all(not set(c['targets']) & (heard[c['case']] | set(c['history'])) for c in cases))
    rule('kr = half of the targets or more', all(c['kr'] == (sum(songs[place[t]]['region'] == 'KR' for t in c['targets']) * 2 >= len(c['targets'])) for c in cases))

    # ---- No listen at or after T_VAL in training
    kept = np.load(WORK / 'sessions.npz')
    rule('training listens all before T_VAL', kept['when'].max() < cut_of['val'], str(pd.Timestamp(int(kept['when'].max()), unit='s')))

    # ---- Against the raw pieces, with other code than prepare.py
    vocabulary, original = pa.array(ids), []
    listens, seen_by, who_heard = Counter(), Counter(), []
    pieces = len(list(RAW.glob('?.parquet')))
    for n in range(pieces):
        table = pq.read_table(RAW / f'{n}.parquet', columns=['user_id', 'listened_at', 'recording_mbid'], read_dictionary=['recording_mbid'])
        original.append(set(pc.unique(table['user_id']).to_pylist()))
        table = table.filter(pc.is_in(table['recording_mbid'], value_set=vocabulary))
        song = pc.index_in(table['recording_mbid'].cast(pa.string()), value_set=vocabulary).to_numpy()
        when = table['listened_at'].cast(pa.timestamp('s'), safe=False).cast(pa.int64()).to_numpy()
        who_heard.append((table['user_id'].to_numpy(), when, song))
    rule('no person in two pieces', sum(map(len, original)) == len(set().union(*original)), sum(map(len, original)))
    who, when, song = (np.concatenate(x) for x in zip(*who_heard))
    del who_heard
    early = (when < cut_of['val']) & (when >= int(pd.Timestamp('2005-01-01').timestamp()))
    pairs = np.unique(np.stack([song[early], who[early]]), axis=1)
    rule('`users` of every song counts training listens only', (np.bincount(pairs[0], minlength=len(ids)) == [s['users'] for s in songs]).all())
    raw_count = np.bincount(song[early], minlength=len(ids))
    ours = np.array([s['listens'] for s in songs])
    rule('`listens` never above the raw training count', (ours <= raw_count).all(), f'{ours.sum()} of {raw_count.sum()} (rest: same listen twice)')
    # Each case must be one real person: find the person by the heard songs, then derive the case again.
    order = np.lexsort((when, who))
    who, when, song = who[order], when[order], song[order]
    edges = np.concatenate([[0], np.flatnonzero(np.diff(who)) + 1, [len(who)]])
    ranges = list(zip(edges[:-1], edges[1:]))
    by_heard = {}
    for name, cut in cut_of.items():
        for a, b in ranges:
            by_heard[(name, frozenset(song[a:b][when[a:b] < cut].tolist()))] = (a, b)
    wrong = users_used = 0
    persons = set()
    for c in cases:
        cut = cut_of[c['split']]
        found = by_heard.get((c['split'], frozenset(place[h] for h in heard[c['case']])))
        if found is None:
            wrong += 1
            continue
        a, b = found
        persons.add(a)
        s, t = song[a:b], when[a:b]
        targets = set(s[(t >= cut) & (t < cut + 90 * 86400)].tolist()) - set(s[t < cut].tolist())
        latest = Counter(s[t < cut][-100:].tolist())
        wrong += targets != {place[x] for x in c['targets']} or not set(latest) <= {place[h] for h in c['history']} | set(s[t < cut].tolist()) \
            or place[c['history'][-1]] not in s[(t == t[t < cut].max())].tolist()
    rule('every case is found again in the raw pieces', wrong == 0 and len(persons) == len(cases), f'{wrong} wrong, {len(persons)} people')

    # ---- No original number in the files
    # Case and person numbers are small numbers from 0; the keys above leave no place for another number.
    rule('case numbers run from 0', [c['case'] for c in cases] == list(range(len(cases))))
    numbers = np.unique(kept['who'])
    rule('person numbers in work/ are new ones', numbers.max() < sum(map(len, original)) and not (set(numbers.tolist()) >= set().union(*original)))

    if not args.data_only:
        files = sorted(OUT.glob('vectors-*.f32'))
        rule('vectors for 3 seeds', len(files) >= 3, [f.name for f in files])
        trained = np.zeros(len(ids), bool)
        trained[kept['song']] = True
        for file in files:
            about = json.loads(file.with_suffix('.json').read_text())
            vectors = np.fromfile(file, '<f4')
            rule(f'{file.name} size', len(vectors) == about['dim'] * len(ids) and about['count'] == len(ids))
            vectors = vectors.reshape(len(ids), -1)
            length = np.linalg.norm(vectors, axis=1)
            rule(f'{file.name} finite, length 1 or 0', np.isfinite(vectors).all() and (np.isclose(length, 1, atol=1e-4) | (length == 0)).all(), f'{int((length == 0).sum())} zero')
            rule(f'{file.name} a song without sessions is zero', (length[~trained] == 0).all())
        # Order: songs of a shared list must be nearer than songs by chance.
        chance = np.random.default_rng(0)
        pairs = np.array([(i, place[r['similar'][0][0]]) for i, r in enumerate(lists) if r['similar']])
        near = (vectors[pairs[:, 0]] * vectors[pairs[:, 1]]).sum(1).mean()
        far = (vectors[pairs[:, 0]] * vectors[chance.permutation(pairs[:, 1])]).sum(1).mean()
        rule('vectors are in the order of songs.jsonl', near > far + 0.2, f'cosine to the best of the list {near:.2f}, to a chance song {far:.2f}')
        name = lambda i: f"{songs[i]['artist']} - {songs[i]['title']}"
        for artist, title in WELL_KNOWN:
            found = [i for i, s in enumerate(songs) if s['artist'].casefold() == artist.casefold() and (title is None or s['title'].casefold() == title.casefold())]
            if not found:
                print(f'\n{artist} {title or ""}: not in the vocabulary')
                continue
            i = max(found, key=lambda i: songs[i]['users'])
            close = vectors @ vectors[i]
            close[i] = -1
            print(f"\n{name(i)} ({songs[i]['users']} people)")
            for j in np.argsort(-close)[:5]:
                print(f'  {close[j]:.2f} {name(j)} ({songs[j]["users"]})')
    print('\nall rules hold' if not bad else f'\n{bad} rules broken')
    sys.exit(bool(bad))


if __name__ == '__main__':
    main()
