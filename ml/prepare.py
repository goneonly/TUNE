"""Makes the files for training and comparing from the raw pieces (docs/impl/dl/contract.md, chapters 1-3).

Run: python3 ml/prepare.py [--sample <listenbrainz-sample-dump-*.tar.zst>] [--pieces 4] [--out ml/data/out]
     [--korean ml/data/korean/artists-0-8.json]  Korean artists as ml/korean.py finds them; the sample alone misses many
     [--also ml/data/out/songs.jsonl]           keeps these songs too, so that two models can be compared on the same songs
The sample archive (tags, countries, years, lengths) is read once and kept in ml/data/sample/.
Everything that is counted or learned uses listens before T_VAL only. All choices by chance use SEED.
"""
import argparse
import json
import re
import resource
import sqlite3
import tarfile
import time
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq
import scipy.sparse as sp

HERE = Path(__file__).parent
RAW, SAMPLE, OUT = HERE / 'data' / 'raw', HERE / 'data' / 'sample', HERE / 'data' / 'out'
CATALOG = HERE.parent / '.data' / 'catalog.db'

SEED = 20261228
DAY = 86_400
T_VAL, T_TEST = '2026-06-01', '2026-09-01'
FIRST = '2005-01-01'          # earlier times are broken clocks
AFTER_DAYS = 90               # targets: this long after the cut
BEFORE_DAYS = 90              # a listen this shortly before the cut is needed
HISTORY, MIN_HISTORY, MIN_TARGETS, MAX_CASES = 100, 20, 5, 2_000
TEST_SHARE = 0.6              # of the people who fit both cuts, this part goes to test

MAX_SONGS, MIN_USERS, MIN_USERS_KR = 60_000, 5, 3

# ListenBrainz "session_based ... session_300_contribution_5 ... skip_30", the one TUNE uses.
SESSION_GAP = 300             # silence after the end of a song that ends the session
DEFAULT_LENGTH = 180          # of a song whose length is not known
SKIP = 30                     # a song cut off by more than this is a skipped one
CONTRIBUTION = 5              # one person's part in the score of a pair
THRESHOLD = 5                 # a score must be above this: at least two people
LIST_SIZE = 100
MAX_TAGS = 8                  # as scripts/select.mjs chooseTags

HANGUL = '[가-힣]'
seconds = lambda day: int(pd.Timestamp(day).timestamp())
start_time = time.time()


def say(*words) -> None:
    peak = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e9     # bytes on macOS
    print(f'[{time.time() - start_time:4.0f}s {peak:.1f}GB]', *words, flush=True)


# ---- The sample archive: tags, countries, years, lengths

def sample_info(archive: str | None) -> dict:
    kept = SAMPLE / 'info.json'
    if not kept.exists():
        if not archive:
            raise SystemExit('The first run needs --sample <listenbrainz-sample-dump-*.tar.zst>')
        SAMPLE.mkdir(parents=True, exist_ok=True)
        recordings, artists = {}, {}
        with tarfile.open(archive, 'r|zst') as tar:
            for member in tar:
                if member.name.endswith('/artist_country_code.parquet'):
                    codes = pq.read_table(pa.BufferReader(tar.extractfile(member).read())).to_pylist()
                    for row in codes:
                        entry = artists.setdefault(row['artist_mbid'], {})
                        entry.setdefault('name', row['artist_name'])
                        entry['code'] = row['country_code']
                elif member.name.endswith('/recordings_cache.jsonl'):
                    for line in tar.extractfile(member):
                        row = json.loads(line)
                        tags = row.get('tag_data') or {}
                        pack = lambda list_: [[t['tag'], t['count'], int('genre_mbid' in t)] for t in list_ or []]
                        recordings[row['recording_mbid']] = [
                            row['recording_data'].get('length'), (row.get('release_data') or {}).get('year'), pack(tags.get('recording'))]
                        for id_, artist in zip(row['artist_mbids'], row['artist_data']['artists']):
                            entry = artists.setdefault(id_, {})
                            entry.update(name=artist['name'], area=artist.get('area'))
                            if 'tags' not in entry:
                                entry['tags'] = pack([t for t in tags.get('artist') or [] if t.get('artist_mbid') == id_])
        kept.write_text(json.dumps({'recordings': recordings, 'artists': artists}, ensure_ascii=False))
    return json.loads(kept.read_text())


# ---- Listens

def load(pieces):
    """`pieces`: how many from the first, or their numbers. Every listen with a recording id, each person in one run and in the order of time: person, time, recording code; and the id of each code."""
    parts, dictionaries, people, total, twice = [], [], [], 0, 0
    for n in range(pieces) if isinstance(pieces, int) else pieces:
        file = pq.ParquetFile(RAW / f'{n}.parquet', read_dictionary=['recording_mbid'])
        column = file.read(columns=['recording_mbid']).unify_dictionaries()['recording_mbid']
        dictionaries.append(column.chunk(0).dictionary)
        code = np.concatenate([c.indices.fill_null(-1).to_numpy(zero_copy_only=False).astype(np.int32) for c in column.chunks])
        del column
        table = file.read(columns=['user_id', 'listened_at'])
        who = table['user_id'].to_numpy()
        when = table['listened_at'].cast(pa.timestamp('s'), safe=False).cast(pa.int64()).to_numpy()
        del table
        total += len(code)
        people.append(np.unique(who))
        ok = (code >= 0) & (when >= seconds(FIRST))
        who, when, code = who[ok], when[ok].astype(np.int32), code[ok]
        order = np.lexsort((code, when, who))
        who, when, code = who[order], when[order], code[order]
        fresh = np.ones(len(who), bool)
        fresh[1:] = (who[1:] != who[:-1]) | (when[1:] != when[:-1]) | (code[1:] != code[:-1])
        twice += int((~fresh).sum())
        known, who = np.unique(who[fresh], return_inverse=True)
        parts.append((known, who.astype(np.int32), when[fresh], code[fresh]))
        del ok, order, fresh, who, when, code
        say('read piece', n)
    assert len(np.unique(np.concatenate(people))) == sum(map(len, people)), 'a person is in two pieces'
    # One number per recording id over all pieces.
    whole = pa.chunked_array(dictionaries).combine_chunks().dictionary_encode()
    ids, new = whole.dictionary, whole.indices.to_numpy().astype(np.int32)
    first = np.cumsum([0] + [len(d) for d in dictionaries])
    code = np.concatenate([new[first[n] + part[3]] for n, part in enumerate(parts)])
    # New numbers in a random order: neither the original numbers nor their order can be read from them.
    before = np.cumsum([0] + [len(part[0]) for part in parts])
    number = np.random.default_rng(SEED).permutation(before[-1]).astype(np.int32)
    who = np.concatenate([number[before[n] + part[1]] for n, part in enumerate(parts)])
    when = np.concatenate([part[2] for part in parts])
    counts = {'perPiece': np.diff(before).tolist(), 'listens': total, 'people': sum(map(len, people)), 'listensWithId': len(who) + twice, 'peopleWithId': int(before[-1]), 'sameTwice': twice}
    return who, when, code, ids, counts


def names_of(pieces: int, wanted: pa.Array):
    """For the wanted recordings: the most common title, artist line and artist ids. Also the names of single artists."""
    votes, single = defaultdict(Counter), {}
    for n in range(pieces):
        file = pq.ParquetFile(RAW / f'{n}.parquet')
        for group in range(file.num_row_groups):
            part = file.read_row_group(group, columns=['listened_at', 'recording_mbid', 'recording_name', 'artist_name', 'artist_credit_mbids'])
            part = part.filter(pc.and_(pc.is_in(part['recording_mbid'], value_set=wanted),
                                       pc.less(part['listened_at'], pa.scalar(pd.Timestamp(T_VAL), pa.timestamp('ns')))))
            frame = part.to_pandas()
            frame['artist_credit_mbids'] = [tuple(x) if x is not None else () for x in frame['artist_credit_mbids']]
            sizes = frame.groupby(['recording_mbid', 'recording_name', 'artist_name', 'artist_credit_mbids'], observed=True).size()
            for (id_, title, artist, artists), size in sizes.items():
                votes[id_][(title, artist, artists)] += size
                if len(artists) == 1:
                    single.setdefault(artists[0], Counter())[artist] += size
        say('names from piece', n)
    best = lambda c: min(c.items(), key=lambda kv: (-kv[1], kv[0]))[0]
    return {id_: best(c) for id_, c in votes.items()}, {id_: best(c) for id_, c in single.items()}


# ---- Sessions

def sessions(who, when, code, lengths):
    """The session number of every listen, and which listens were skipped."""
    length = lengths[code]
    known = length > 0
    gap = np.full(len(who), 10**9, np.int64)
    same = who[1:] == who[:-1]
    gap[1:][same] = when[1:][same].astype(np.int64) - when[:-1][same] - np.where(known, length, DEFAULT_LENGTH)[:-1][same]
    number = np.cumsum(gap > SESSION_GAP) - 1
    skipped = np.zeros(len(who), bool)
    start = np.full(len(who), 10**9, np.int64)
    start[:-1][same] = when[1:][same] - when[:-1][same]
    # Without a known length only a song that made way within 30 s counts as skipped.
    skipped[:-1] = same & np.where(known[:-1], gap[1:] < -SKIP, start[:-1] < SKIP)
    return number.astype(np.int32), skipped


def co_listens(who, session, song, songs: int):
    """Per song the up to LIST_SIZE best others: people who heard both in one session, each counted up to CONTRIBUTION times."""
    keys, row = np.unique(session, return_inverse=True)
    matrix = sp.csr_matrix((np.ones(len(song), np.int32), (row, song)), shape=(len(keys), songs))
    matrix.sum_duplicates()
    owner = np.empty(len(keys), np.int32)
    owner[row] = who
    edges = np.concatenate([[0], np.flatnonzero(np.diff(owner)) + 1, [len(keys)]])
    lists, block = [], 6_000
    for first in range(0, songs, block):
        last = min(first + block, songs)
        score = np.zeros((last - first, songs), np.uint16)
        for a, b in zip(edges[:-1], edges[1:]):
            own = matrix[a:b]
            left = own[:, first:last]
            if left.nnz == 0:
                continue
            pairs = (left.T.tocsr() @ own).tocoo()
            score[pairs.row, pairs.col] += np.minimum(pairs.data, CONTRIBUTION).astype(np.uint16)
        for i in range(last - first):
            line = score[i]
            line[first + i] = 0
            found = np.flatnonzero(line > THRESHOLD)
            best = found[np.lexsort((found, -line[found].astype(np.int64)))][:LIST_SIZE]
            lists.append([(int(j), int(line[j])) for j in best])
        say('lists', last, 'of', songs)
    return lists


# ---- Tags, as scripts/select.mjs chooseTags does

def choose_tags(songs: list[dict]) -> None:
    artists_with = defaultdict(set)
    for song in songs:
        for tag, _, _ in song['own'] + song['theirs']:
            artists_with[tag].add(song['artists'][0]['id'] if song['artists'] else song['artist'])
    noise = re.compile(r'(^|[^a-z])temp([^a-z]|$)|charts', re.I)
    for song in songs:
        tags = {}
        for group in (song.pop('own'), song.pop('theirs')):
            usable = [t for t in group if t[1] >= 1 and not noise.search(t[0]) and (t[2] or len(artists_with[t[0]]) >= 2)]
            for tag, count, _ in sorted(usable, key=lambda t: (-t[1], t[0])):
                if len(tags) < MAX_TAGS:
                    tags.setdefault(tag, count)
        song['tags'] = [{'name': name, 'count': count} for name, count in tags.items()]


# ---- Cases

def cases_at(cut: int, who, when, song):
    """Everyone who fits the rules at this cut: person -> (history, targets, all heard before). `song` is the place in the vocabulary or -1."""
    fit, seen = {}, Counter()
    edges = np.concatenate([[0], np.flatnonzero(np.diff(who)) + 1, [len(who)]])
    for a, b in zip(edges[:-1], edges[1:]):
        times, middle = when[a:b], a + np.searchsorted(when[a:b], cut)
        end = a + np.searchsorted(times, cut + AFTER_DAYS * DAY)
        if middle == a or when[middle - 1] < cut - BEFORE_DAYS * DAY:
            continue
        seen['heardShortlyBefore'] += 1
        before = song[a:middle]
        before = before[before >= 0]
        if len(before) == 0:
            continue
        history = before[np.concatenate([[True], before[1:] != before[:-1]])][-HISTORY:]
        if len(history) < MIN_HISTORY:
            continue
        seen['enoughHistory'] += 1
        # `before` holds every listen before the cut that is in the vocabulary, not only the last 100.
        old, targets = set(before.tolist()), {}
        for s in song[middle:end].tolist():
            if s >= 0 and s not in old:
                targets.setdefault(s, None)
        if len(targets) < MIN_TARGETS:
            continue
        seen['enoughTargets'] += 1
        fit[int(who[a])] = (history.tolist(), list(targets), sorted(old))
    return fit, dict(seen)


def write_lines(path: Path, rows) -> None:
    with path.open('w', encoding='utf-8') as file:
        for row in rows:
            file.write(json.dumps(row, ensure_ascii=False, separators=(',', ':')) + '\n')


def main() -> None:
    pa.set_memory_pool(pa.system_memory_pool())     # gives memory back at once
    parser = argparse.ArgumentParser()
    parser.add_argument('--sample')
    parser.add_argument('--pieces', type=int, default=4)
    parser.add_argument('--out', type=Path, default=OUT)
    parser.add_argument('--korean', type=Path)
    parser.add_argument('--also', type=Path)
    parser.add_argument('--min-korean', type=int, default=MIN_USERS_KR)
    args = parser.parse_args()
    out = args.out
    work = out.parent / 'work'     # for train.py and check.py only, not for the comparison
    out.mkdir(parents=True, exist_ok=True)
    work.mkdir(exist_ok=True)

    info = sample_info(args.sample)
    artists_known, recordings_known = info['artists'], info['recordings']
    korean_artists = {id_ for id_, a in artists_known.items() if a.get('code') == 'KOR' or a.get('area') in ('South Korea', 'Seoul')}
    if args.korean:
        korean_artists |= set(json.loads(args.korean.read_text()))
    say('sample:', len(recordings_known), 'recordings,', len(artists_known), 'artists,', len(korean_artists), 'Korean')

    who, when, code, ids, meta_counts = load(args.pieces)
    val, test = seconds(T_VAL), seconds(T_TEST)
    training = when < val
    say(meta_counts, 'training listens', int(training.sum()))

    # Vocabulary: counted before T_VAL only.
    listens = np.bincount(code[training], minlength=len(ids))
    pairs = np.unique(code[training].astype(np.int64) * (who.max() + 1) + who[training])
    users = np.bincount(pairs // (who.max() + 1), minlength=len(ids))
    del pairs
    maybe = np.flatnonzero(users >= MIN_USERS_KR)
    say('songs with 3 people or more:', len(maybe), ' 5 or more:', int((users >= MIN_USERS).sum()))
    names, single = names_of(args.pieces, ids.take(pa.array(maybe)))

    korean = np.zeros(len(ids), bool)
    ids_maybe = ids.take(pa.array(maybe)).to_pylist()
    hangul = re.compile(HANGUL)
    for c, id_ in zip(maybe, ids_maybe):
        title, artist, artists = names[id_]
        korean[c] = bool(hangul.search(title) or hangul.search(artist) or any(a in korean_artists for a in artists))
    chosen = np.flatnonzero((users >= MIN_USERS) | (korean & (users >= args.min_korean)))
    fits = len(chosen)
    # Korean songs first, then by people and listens; only matters above MAX_SONGS.
    chosen = chosen[np.lexsort((chosen, -listens[chosen], -users[chosen], ~korean[chosen]))][:MAX_SONGS]
    learn = set(ids.take(pa.array(chosen)).to_pylist())     # the songs a model file holds
    if args.also:
        older = pa.array([json.loads(line)['id'] for line in args.also.open(encoding='utf-8')], ids.type)
        at = pc.index_in(older, value_set=ids).drop_null().to_numpy(zero_copy_only=False)
        chosen = np.union1d(chosen, at[users[at] >= MIN_USERS_KR])
    chosen_ids = ids.take(pa.array(chosen)).to_pylist()
    order = sorted(range(len(chosen)), key=lambda i: chosen_ids[i])
    chosen, chosen_ids = chosen[order], [chosen_ids[i] for i in order]
    place = np.full(len(ids), -1, np.int32)
    place[chosen] = np.arange(len(chosen))
    say('vocabulary', len(chosen), 'of', fits, 'Korean', int(korean[chosen].sum()))

    songs = []
    for c, id_ in zip(chosen, chosen_ids):
        title, artist, artists = names[id_]
        entry = recordings_known.get(id_) or [None, None, []]
        name = lambda a: (artists_known.get(a) or {}).get('name') or single.get(a) or artist
        songs.append({'id': id_, 'title': title, 'artist': artist, 'artists': [{'id': a, 'name': name(a)} for a in artists],
                      'own': entry[2], 'theirs': [t for a in artists for t in (artists_known.get(a) or {}).get('tags') or []],
                      'region': 'KR' if korean[c] else 'OTHER', 'releaseDate': str(entry[1]) if entry[1] else None,
                      'listens': int(listens[c]), 'users': int(users[c])})
    choose_tags(songs)
    songs = [{k: s[k] for k in ('id', 'title', 'artist', 'artists', 'tags', 'region', 'releaseDate', 'listens', 'users')} for s in songs]
    write_lines(out / 'songs.jsonl', songs)

    twins = defaultdict(list)
    for i, s in enumerate(songs):
        twins[(s['title'].casefold(), s['artists'][0]['id'] if s['artists'] else s['artist'].casefold())].append(i)
    twin_of = {i: key for key, group in twins.items() for i in group}

    # Sessions of the training listens.
    lengths = np.zeros(len(ids), np.int32)
    with_length = [id_ for id_, entry in recordings_known.items() if entry[0]]
    at = pc.index_in(pa.array(with_length), value_set=ids).to_numpy(zero_copy_only=False)
    for id_, i in zip(with_length, at):
        if i == i:      # not NaN: somebody heard it
            lengths[int(i)] = min(recordings_known[id_][0] // 1000, 3600)
    del info, recordings_known, artists_known, names
    t_who, t_code = who[training], code[training]
    number, skipped = sessions(t_who, when[training], t_code, lengths)
    keep = ~skipped & (place[t_code] >= 0)
    s_who, s_number, s_song = t_who[keep], number[keep], place[t_code[keep]]
    assert when[training].max() < val
    (work / 'learn.json').write_text(json.dumps(sorted(learn)))
    # Which piece a person is from: person numbers are given out in the same way in load().
    piece = np.empty(sum(meta_counts['perPiece']), np.int8)
    piece[np.random.default_rng(SEED).permutation(len(piece))] = np.repeat(np.arange(len(meta_counts['perPiece'])), meta_counts['perPiece'])
    np.savez(work / 'sessions.npz', piece=piece, who=s_who, session=s_number, song=s_song, when=when[training][keep])   # in the order of time
    say('sessions', len(np.unique(s_number)), 'listens in them', len(s_song), 'skipped', int(skipped.sum()))
    lists = co_listens(s_who, s_number, s_song, len(songs))
    write_lines(out / 'lists.jsonl', ({'id': id_, 'similar': [[chosen_ids[j], score] for j, score in line]} for id_, line in zip(chosen_ids, lists)))

    # Cases. People who fit both cuts are divided by chance; nobody is in both.
    song = place[code]
    fit_val, seen_val = cases_at(val, who, when, song)
    fit_test, seen_test = cases_at(test, who, when, song)
    chance = np.random.default_rng(SEED + 1)
    both = sorted(set(fit_val) & set(fit_test))
    to_test = {p for p in both if chance.random() < TEST_SHARE}
    pick = {'val': sorted(p for p in fit_val if p not in to_test), 'test': sorted(p for p in fit_test if p not in fit_val or p in to_test)}
    heard_rows = []
    rows, number_of, twin_targets, all_targets = [], 0, 0, 0
    for split, fit in (('val', fit_val), ('test', fit_test)):
        people = [pick[split][i] for i in chance.permutation(len(pick[split]))[:MAX_CASES]]
        pick[split] = people
        for person in people:
            history, targets, heard = fit[person]
            kr = sum(songs[t]['region'] == 'KR' for t in targets) * 2 >= len(targets)
            old = {twin_of[s] for s in heard}
            heard_rows.append({'case': number_of, 'heard': [chosen_ids[s] for s in heard]})
            twin_targets += sum(twin_of[t] in old for t in targets)
            all_targets += len(targets)
            rows.append({'case': number_of, 'split': split, 'history': [chosen_ids[s] for s in history],
                         'targets': [chosen_ids[t] for t in targets], 'kr': kr})
            number_of += 1
    assert not set(pick['val']) & set(pick['test'])
    write_lines(out / 'cases.jsonl', rows)
    write_lines(work / 'heard.jsonl', heard_rows)   # every song of the vocabulary heard before the cut, not only the last 100 listens
    # Who a case is, by the new number.
    np.savez(work / 'cases-people.npz', person=np.array(pick['val'] + pick['test'], np.int32))

    ours = set()
    if CATALOG.exists():
        with sqlite3.connect(f'file:{CATALOG}?mode=ro', uri=True) as db:
            ours = {r[0] for r in db.execute('SELECT id FROM songs')}
    top = np.sort(np.bincount(s_who))[::-1]
    place_of = {id_: i for i, id_ in enumerate(chosen_ids)}
    of = lambda split: [r for r in rows if r['split'] == split]
    meta = {
        'source': 'listenbrainz-dump-2852-20261215 (CC0), pieces 0-%d' % (args.pieces - 1), 'seed': SEED,
        'tVal': T_VAL, 'tTest': T_TEST, 'targetDays': AFTER_DAYS, 'raw': meta_counts,
        'trainingListens': int(training.sum()), 'trainingPeople': len(np.unique(who[training])),
        'sessionRule': {'gapSeconds': SESSION_GAP, 'skipSeconds': SKIP, 'defaultLength': DEFAULT_LENGTH,
                        'contribution': CONTRIBUTION, 'scoreAbove': THRESHOLD, 'limit': LIST_SIZE},
        'sessionListens': int(len(s_song)), 'sessions': len(np.unique(s_number)),
        'heaviestPersonShare': round(float(top[0] / top.sum()), 4), 'heaviest10Share': round(float(top[:10].sum() / top.sum()), 4),
        'songsThatFit': fits, 'songs': len(songs), 'koreanSongs': sum(s['region'] == 'KR' for s in songs),
        'songsWithTags': sum(bool(s['tags']) for s in songs), 'koreanSongsWithTags': sum(bool(s['tags']) and s['region'] == 'KR' for s in songs),
        'songsWithYear': sum(s['releaseDate'] is not None for s in songs),
        'songsWithList': sum(bool(line) for line in lists), 'koreanSongsWithList': sum(bool(line) and s['region'] == 'KR' for s, line in zip(songs, lists)),
        'listEntries': sum(map(len, lists)), 'inTuneCatalog': sum(s['id'] in ours for s in songs), 'tuneCatalog': len(ours),
        'twinGroups': sum(len(g) > 1 for g in twins.values()), 'songsWithTwin': sum(len(g) for g in twins.values() if len(g) > 1),
        'targetsWithHeardTwin': round(twin_targets / max(1, all_targets), 4),
        'stepsVal': seen_val, 'stepsTest': seen_test, 'fitBoth': len(both),
        'casesAnyKr': {s: sum(any(songs[place_of[t]]['region'] == 'KR' for t in r['targets']) for r in of(s)) for s in ('val', 'test')},
        'cases': {s: len(of(s)) for s in ('val', 'test')}, 'casesKr': {s: sum(r['kr'] for r in of(s)) for s in ('val', 'test')},
        'medianHeard': float(np.median([len(r['heard']) for r in heard_rows] or [0])),
        'medianTargets': {s: float(np.median([len(r['targets']) for r in of(s)] or [0])) for s in ('val', 'test')},
    }
    (out / 'meta.json').write_text(json.dumps(meta, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    say(json.dumps(meta, ensure_ascii=False, indent=2))


if __name__ == '__main__':
    main()
