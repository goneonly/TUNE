"""Learns one vector per song (Item2Vec: skip-gram with negative sampling) from the sessions before T_VAL.

Run: python3 ml/train.py --quick            one small run, about a minute
     python3 ml/train.py --search           tries settings, judged by the 'val' cases only
     python3 ml/train.py --seeds 1 2 3      trains the chosen setting and writes ml/data/out/vectors-item2vec-s<seed>.f32
"""
import argparse
import json
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F

OUT = Path(__file__).parent / 'data' / 'out'
WORK = Path(__file__).parent / 'data' / 'work'
NAME = 'item2vec'
CHOSEN = {'dim': 128, 'window': 5, 'epochs': 10, 'negatives': 10, 'subsample': 1e-5, 'rate': 0.003, 'batch': 32768, 'shared': 1024, 'personShare': 0.02}

DECAY = 0.86       # weight of the k-th latest listen: k ** -DECAY, as DECAY in server/config.ts
SEED_SONGS = 12    # latest different songs whose lists give the songs to rank


class Data:
    def __init__(self, first: int | None = None):
        self.ids = [json.loads(line)['id'] for line in (OUT / 'songs.jsonl').open(encoding='utf-8')]
        place = {id_: i for i, id_ in enumerate(self.ids)}
        kept = np.load(WORK / 'sessions.npz')
        who, session, song = kept['who'], kept['session'], kept['song']
        if first:
            ok = kept['piece'][who] < first
            who, session, song = who[ok], session[ok], song[ok]
        # A song played again and again in a row says nothing about other songs.
        fresh = np.concatenate([[True], (song[1:] != song[:-1]) | (session[1:] != session[:-1])])
        self.who, self.session, self.song = who[fresh], session[fresh], song[fresh].astype(np.int64)
        self.count = np.bincount(self.song, minlength=len(self.ids))
        self.lists = []
        for line in (OUT / 'lists.jsonl').open(encoding='utf-8'):
            self.lists.append([(place[o], s) for o, s in json.loads(line)['similar']])
        # Only 'val': nothing here may look at 'test'.
        self.val = []
        heard = {r['case']: r['heard'] for r in map(json.loads, (WORK / 'heard.jsonl').open(encoding='utf-8'))}
        for line in (OUT / 'cases.jsonl').open(encoding='utf-8'):
            case = json.loads(line)
            if case['split'] == 'val':
                self.val.append(([place[i] for i in case['history']], {place[i] for i in case['targets']},
                                 {place[i] for i in heard[case['case']]}))


def pairs_of_epoch(data: Data, setting: dict, chance: np.random.Generator):
    """(middle, other) pairs: both sides, a random part of the window, frequent songs thinned out, heavy people capped."""
    share = data.count / data.count.sum()
    keep_song = np.minimum(1, np.sqrt(setting['subsample'] / np.maximum(share, 1e-12)))
    keep = chance.random(len(data.song)) < keep_song[data.song]
    song, session, who = data.song[keep], data.session[keep], data.who[keep]
    reach = chance.integers(1, setting['window'] + 1, len(song))
    left, right, owner = [], [], []
    for d in range(1, setting['window'] + 1):
        same = (session[d:] == session[:-d]) & (song[d:] != song[:-d])
        for ok, a, b in ((same & (reach[:-d] >= d), song[:-d], song[d:]), (same & (reach[d:] >= d), song[d:], song[:-d])):
            left.append(a[ok]); right.append(b[ok]); owner.append(who[d:][ok])
    left, right, owner = map(np.concatenate, (left, right, owner))
    size = np.bincount(owner)
    # The limit that makes nobody more than `personShare` of what is left.
    limit = float(size.sum())
    for _ in range(100):
        new = setting['personShare'] * np.minimum(size, limit).sum()
        if abs(new - limit) < 1:
            break
        limit = new
    ok = chance.random(len(owner)) < np.minimum(1, limit / np.maximum(size, 1))[owner]
    left, right = left[ok], right[ok]
    order = chance.permutation(len(left))
    return left[order], right[order], float(np.bincount(owner[ok]).max() / max(1, ok.sum()))


def train(data: Data, setting: dict, seed: int, device: str, limit_steps: int | None = None, quiet=False) -> np.ndarray:
    started = time.time()
    chance = np.random.default_rng(seed)
    torch.manual_seed(seed)
    n, dim = len(data.ids), setting['dim']
    middle = torch.nn.Parameter(((torch.rand(n, dim) - 0.5) / dim).to(device))
    other = torch.nn.Parameter(torch.zeros(n, dim, device=device))
    weight = data.count ** 0.75
    table = torch.from_numpy(np.repeat(np.arange(n), np.ceil(weight / weight.sum() * 5_000_000).astype(np.int64) * (data.count > 0))).to(device)
    optimizer = torch.optim.Adam([middle, other], lr=setting['rate'])
    learned = np.zeros(n, bool)
    step, total = 0, None
    for epoch in range(setting['epochs']):
        left, right, heaviest = pairs_of_epoch(data, setting, chance)
        learned[left] = True
        steps = len(left) // setting['batch'] + 1
        total = total or steps * setting['epochs']
        a, b = torch.from_numpy(left), torch.from_numpy(right)
        loss_sum, before = torch.zeros((), device=device), step
        for i in range(0, len(left), setting['batch']):
            for group in optimizer.param_groups:
                group['lr'] = setting['rate'] * max(0.05, 1 - step / total)
            x, y = a[i:i + setting['batch']].to(device), b[i:i + setting['batch']].to(device)
            # One draw of negatives for the whole batch, weighted as `negatives` per pair: much faster than a draw per pair.
            wrong = table[torch.randint(0, len(table), (setting['shared'],), device=device)]
            v = middle[x]
            good = (v * other[y]).sum(1)
            bad = v @ other[wrong].T
            loss = -(F.logsigmoid(good).mean() + setting['negatives'] * F.logsigmoid(-bad).mean())
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            optimizer.step()
            loss_sum += loss.detach()
            step += 1
            if limit_steps and step >= limit_steps:
                break
        if not quiet:
            print(f'  seed {seed} epoch {epoch + 1}: pairs {len(left)}, heaviest person {heaviest:.3f}, '
                  f'loss {loss_sum.item() / (step - before):.4f}, {time.time() - started:.0f}s', flush=True)
        if limit_steps and step >= limit_steps:
            break
    vectors = middle.detach().cpu().numpy().astype(np.float64)
    if not np.isfinite(vectors).all():
        raise SystemExit(f'Vectors with values that are not finite ({device}); try --device cpu')
    vectors[~learned] = 0
    length = np.linalg.norm(vectors, axis=1, keepdims=True)
    return (vectors / np.where(length > 0, length, 1)).astype('<f4')


def judge(data: Data, score, without_heard=True) -> dict:
    """How well `score(history weights, candidates)` puts the targets first among the songs of the lists; 'val' only.
    Songs heard long before the last 100 listens can never be targets; they are left out unless `without_heard` is False."""
    above, ndcg, used = [], [], 0
    for history, targets, heard in data.val:
        weights = {}
        for k, song in enumerate(reversed(history), 1):
            weights[song] = weights.get(song, 0) + k ** -DECAY
        latest = list(dict.fromkeys(reversed(history)))[:SEED_SONGS]
        candidates = np.array(sorted({o for s in latest for o, _ in data.lists[s]} - set(history) - (heard if without_heard else set())), np.int64)
        good = np.isin(candidates, list(targets))
        if good.sum() == 0 or good.all():
            continue
        used += 1
        values = score(weights, candidates)
        order = np.lexsort((candidates, -values))
        hit = good[order]
        places = np.flatnonzero(hit)
        g, b = len(places), len(hit) - len(places)
        above.append(1 - (places - np.arange(g)).sum() / (g * b))
        ideal = (1 / np.log2(np.arange(min(5, len(targets))) + 2)).sum()
        ndcg.append((hit[:5] / np.log2(np.arange(len(hit[:5])) + 2)).sum() / ideal)
    return {'cases': used, 'auc': round(float(np.mean(above)), 4), 'ndcg5': round(float(np.mean(ndcg)), 4),
            'ndcg5Error': round(float(np.std(ndcg) / np.sqrt(used)), 4)}


def by_vectors(vectors):
    def score(weights, candidates):
        songs = np.array(list(weights))
        middle = np.array(list(weights.values())) @ vectors[songs]
        return vectors[candidates] @ middle
    return score


def by_lists(data):
    def score(weights, candidates):
        total = {}
        for song, w in weights.items():
            for other, s in data.lists[song]:
                total[other] = total.get(other, 0) + w * s
        return np.array([total.get(int(c), 0) for c in candidates])
    return score


def main() -> None:
    global OUT, WORK
    parser = argparse.ArgumentParser()
    parser.add_argument('--quick', action='store_true')
    parser.add_argument('--search', action='store_true')
    parser.add_argument('--seeds', type=int, nargs='*', default=[])
    parser.add_argument('--device', default='mps' if torch.backends.mps.is_available() else 'cpu')
    parser.add_argument('--out', type=Path, default=OUT)
    parser.add_argument('--first', type=int, help='learns from the people of the first pieces only; the file is called item2vec-first<n>')
    args = parser.parse_args()
    OUT, WORK = args.out, args.out.parent / 'work'
    data = Data(args.first)
    name = NAME + (f'-first{args.first}' if args.first else '')
    print(len(data.ids), 'songs,', len(data.song), 'listens in sessions,', len(data.val), 'val cases', flush=True)
    chance = np.random.default_rng(0)
    print('by chance ', judge(data, lambda w, c: chance.random(len(c))))
    print('popularity', judge(data, lambda w, c: data.count[c].astype(float)))
    print('lists sum ', judge(data, by_lists(data)), flush=True)
    if args.quick:
        for device in dict.fromkeys(['cpu', args.device]):
            started = time.time()
            vectors = train(data, CHOSEN, 1, device, limit_steps=300)
            print(device, f'300 steps in {time.time() - started:.1f}s', judge(data, by_vectors(vectors)), flush=True)
    if args.search:
        old = {'subsample': 1e-4}
        for change in ({**old, 'epochs': 3}, {'epochs': 3}, {**old, 'epochs': 3, 'window': 10}, {**old, 'epochs': 3, 'window': 3}, {**old, 'epochs': 3, 'dim': 64}, {**old, 'epochs': 3, 'rate': 0.001}, {**old}, {}):
            started = time.time()
            vectors = train(data, {**CHOSEN, **change}, 1, args.device, quiet=True)
            print(json.dumps(change), judge(data, by_vectors(vectors)), f'{time.time() - started:.0f}s', flush=True)
    for seed in args.seeds:
        vectors = train(data, CHOSEN, seed, args.device)
        result = judge(data, by_vectors(vectors))
        print('seed', seed, result, flush=True)
        path = OUT / f'vectors-{name}-s{seed}'
        vectors.tofile(path.with_suffix('.f32'))
        path.with_suffix('.json').write_text(json.dumps({
            'dim': CHOSEN['dim'], 'count': len(data.ids), 'name': name, 'seed': seed,
            'settings': {**CHOSEN, 'device': args.device, 'notLearned': int((~vectors.any(axis=1)).sum()), 'valCheck': result}}, indent=2) + '\n')


if __name__ == '__main__':
    main()
