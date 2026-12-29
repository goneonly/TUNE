"""People that neither training nor tuning has seen, for the last comparison (docs/impl/dl/candidates.md).

Run: python3 ml/fetch.py 8 && python3 ml/newcomers.py
Takes the pieces 4-7 and the vocabulary of ml/data/out, and writes ml/data/new/ in the layout that ml/eval/run.ts reads:
  node ml/eval/run.ts pools --data=ml/data/new --split=test
"""
import json

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc
import pyarrow.parquet as pq

from prepare import AFTER_DAYS, HERE, MAX_CASES, OUT, RAW, SEED, T_TEST, cases_at, load, say, seconds, write_lines

PIECES = range(4, 8)
NEW = HERE / 'data' / 'new'


def main() -> None:
    pa.set_memory_pool(pa.system_memory_pool())
    people = lambda numbers: set().union(*(pc.unique(pq.read_table(RAW / f'{n}.parquet', columns=['user_id'])['user_id']).to_pylist() for n in numbers))
    assert not people(range(4)) & people(PIECES), 'a person of the training pieces is here again'
    songs = [json.loads(line) for line in (OUT / 'songs.jsonl').open(encoding='utf-8')]
    who, when, code, ids, counts = load(PIECES)
    at = pc.index_in(ids, value_set=pa.array([s['id'] for s in songs], ids.type)).fill_null(-1).to_numpy(zero_copy_only=False).astype(np.int32)
    fit, steps = cases_at(seconds(T_TEST), who, when, at[code])
    chosen = np.random.default_rng(SEED + 2).permutation(sorted(fit))[:MAX_CASES].tolist()
    rows, heard_rows = [], []
    for number, person in enumerate(chosen):
        history, targets, heard = fit[person]
        kr = sum(songs[t]['region'] == 'KR' for t in targets) * 2 >= len(targets)
        name = lambda places: [songs[i]['id'] for i in places]
        rows.append({'case': number, 'split': 'test', 'history': name(history), 'targets': name(targets), 'kr': kr})
        heard_rows.append({'case': number, 'heard': name(heard)})
    for folder in ('out', 'work'):
        (NEW / folder).mkdir(parents=True, exist_ok=True)
    write_lines(NEW / 'out' / 'cases.jsonl', rows)
    write_lines(NEW / 'work' / 'heard.jsonl', heard_rows)
    # Songs, lists and the store stay those of the training period.
    for path in ('out/songs.jsonl', 'out/lists.jsonl', 'eval.db', 'genre-seeds.json'):
        link = NEW / path
        if not link.is_symlink():
            link.symlink_to((HERE / 'data' / path).resolve())
    meta = {'pieces': list(PIECES), 'tTest': T_TEST, 'targetDays': AFTER_DAYS, 'raw': counts, 'steps': steps, 'cases': len(rows), 'casesKr': sum(r['kr'] for r in rows)}
    (NEW / 'out' / 'meta.json').write_text(json.dumps(meta, indent=2) + '\n')
    say(json.dumps(meta))


if __name__ == '__main__':
    main()
