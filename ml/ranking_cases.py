"""Cases to learn the choice of the five songs from (docs/impl/dl/ranking.md).

Run: python3 ml/ranking_cases.py [--data ml/data] [--pieces 4 8] [--folder ranking]
The people of the pieces 4-7, at three cuts. They are not among the people of the vectors, of val or of test.
Writes ml/data/ranking/{out/cases.jsonl,work/heard.jsonl}. `person` is only a running number.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import pyarrow as pa
import pyarrow.compute as pc

from prepare import OUT, cases_at, load, say, seconds, write_lines

CUTS = ('2026-06-01', '2026-07-16', '2026-09-01')

if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--data', type=Path, default=OUT.parent, help='the folder with out/songs.jsonl')
    parser.add_argument('--pieces', type=int, nargs=2, default=(4, 8))
    parser.add_argument('--folder', default='ranking')
    args = parser.parse_args()
    pa.set_memory_pool(pa.system_memory_pool())
    songs = [json.loads(line)['id'] for line in (args.data / 'out' / 'songs.jsonl').open(encoding='utf-8')]
    who, when, code, ids, _ = load(range(*args.pieces))
    song = pc.index_in(ids, value_set=pa.array(songs, ids.type)).fill_null(-1).to_numpy(zero_copy_only=False).astype(np.int32)[code]
    rows, heard_rows, numbers = [], [], {}
    for cut in CUTS:
        fit, steps = cases_at(seconds(cut), who, when, song)
        say(cut, json.dumps(steps))
        for person in sorted(fit):
            history, targets, heard = fit[person]
            name = lambda places: [songs[i] for i in places]
            case = len(rows)
            rows.append({'case': case, 'split': 'train', 'person': numbers.setdefault(person, len(numbers)), 'cut': cut, 'history': name(history), 'targets': name(targets), 'kr': False})
            heard_rows.append({'case': case, 'heard': name(heard)})
    folder = args.data / args.folder
    for part in ('out', 'work'):
        (folder / part).mkdir(parents=True, exist_ok=True)
    write_lines(folder / 'out' / 'cases.jsonl', rows)
    write_lines(folder / 'work' / 'heard.jsonl', heard_rows)
    say(f'{len(rows)} cases of {len(numbers)} people')
