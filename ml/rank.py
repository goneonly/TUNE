"""Learns the choice of the five songs from the signals of ml/eval/rank.ts (docs/impl/dl/ranking.md).

Run: python3 ml/rank.py cv              five groups of people of train-live: every kind and strength
     python3 ml/rank.py shipped              learned anew (linear 0.01 2, five groups) against server/data/ranking.json
     python3 ml/rank.py export KIND L2 STRENGTH            the file the server reads (linear only)
     python3 ml/rank.py check KIND L2 STRENGTH NAME...     learns from all of train-live, measures NAME (val-live ...)
At the end of any of them: --train=NAME for other signals than train-live, --file=PATH for another file than server/data/ranking.json.
"""
import json
import sys
from pathlib import Path

import numpy as np
import torch

FOLDER = Path(__file__).parent / 'data' / 'ranking'
DISCOUNT = 1 / np.log2(np.arange(5) + 2)
KINDS = {'popular': 0, 'linear': 0, 'mlp8': 8, 'mlp32': 32}


def read(name):
    info = json.loads((FOLDER / f'{name}.json').read_text())
    width = len(info['signals'])
    x = np.fromfile(FOLDER / f'{name}.x.f32', '<f4').reshape(-1, width)
    sim = np.memmap(FOLDER / f'{name}.sim.f32', '<f4', 'r')
    cases, a, b = info['cases'], 0, 0
    for c in cases:
        n = c['n']
        c['x'], c['sim'] = x[a:a + n], sim[b:b + n * n].reshape(n, n)
        c['y'] = np.zeros(n, np.float32)
        c['y'][c['hits']] = 1
        a, b = a + n, b + n * n
    return cases, info


def picks(score, sim, lam):
    """The same choice as pickDiverse of src/core/recommend.ts; score is the logarithm."""
    if len(score) == 0:
        return []
    top = np.argsort(-np.round(score, 5), kind='stable')[:30]
    relevance = lam * np.exp((score[top] - score[top[0]]) / 2)  # equal ones: the smaller id, as in the app
    close, left, out = np.zeros(len(top)), np.ones(len(top), bool), []
    for _ in range(min(5, len(top))):
        value = np.where(left, relevance - (1 - lam) * close, -np.inf)
        i = int(np.argmax(np.round(value, 5)))
        left[i] = False
        out.append(int(top[i]))
        close = np.maximum(close, sim[top, top[i]])
    return out


def ndcg(chosen, c):
    return float((c['y'][chosen] * DISCOUNT[:len(chosen)]).sum() / DISCOUNT[:min(5, c['targets'])].sum())


# Of the signals of rank.ts. Not used: the artists that were heard (artist, artistHeard: it learned to stay with them), found and learned (no effect),
# korean (few of these people listen to Korean songs, and it moved such songs down for those who do).
USED = [0, 1, 2, 3, 4, 8, 9]
HEARD_ARTIST = 6


def inputs(c, kind):
    return c['x'][:, [0, 4] if kind == 'popular' else USED]


class Net(torch.nn.Module):
    def __init__(self, width, hidden):
        super().__init__()
        self.line = torch.nn.Linear(width, 1, bias=False)
        torch.nn.init.zeros_(self.line.weight)
        self.deep = torch.nn.Sequential(torch.nn.Linear(width, hidden), torch.nn.Tanh(), torch.nn.Linear(hidden, 1, bias=False)) if hidden else None

    def forward(self, x):
        out = self.line(x).squeeze(-1)
        return out if self.deep is None else out + self.deep(x).squeeze(-1)


def learn(cases, kind, l2, seed=1, rounds=300):
    torch.manual_seed(seed)
    cases = [c for c in cases if c['hits']]
    width, most = inputs(cases[0], kind).shape[1], max(c['n'] for c in cases)
    everything = np.concatenate([inputs(c, kind) for c in cases])
    middle, spread = everything.mean(0), everything.std(0) + 1e-6
    x, mask, y = np.zeros((len(cases), most, width), np.float32), np.zeros((len(cases), most), bool), np.zeros((len(cases), most), np.float32)
    for i, c in enumerate(cases):
        x[i, :c['n']], mask[i, :c['n']], y[i, :c['n']] = (inputs(c, kind) - middle) / spread, True, c['y'] / c['y'].sum()
    x, mask, y = torch.tensor(x), torch.tensor(mask), torch.tensor(y)
    net = Net(width, KINDS[kind])
    rate = torch.optim.Adam(net.parameters(), 0.02)
    for _ in range(rounds):
        rate.zero_grad()
        logits = net(x).masked_fill(~mask, -1e9)
        loss = -(y * torch.log_softmax(logits, 1)).sum(1).mean() + l2 * sum((p ** 2).sum() for p in net.parameters())
        loss.backward()
        rate.step()

    def score(c):
        with torch.no_grad():
            return net(torch.tensor((inputs(c, kind) - middle) / spread, dtype=torch.float32)).numpy()
    score.net, score.middle, score.spread = net, middle, spread
    return score


def interval(d, seed=1):
    means = np.sort(np.random.default_rng(seed).choice(d, (2000, len(d))).mean(1))
    return f'{d.mean():+.4f} ({means[50]:+.4f} .. {means[1949]:+.4f})'


def line(name, values, chosen, cases):
    now = np.array([c['now'] for c in cases])
    heard = np.median(np.concatenate([np.array(c['listens'])[p] for c, p in zip(cases, chosen) if p]))
    people = {}
    for c, d in zip(cases, values - now):
        people.setdefault(c['person'], []).append(d)
    others = [ndcg(p, {**c, 'y': c['y'] * (1 - c['x'][:, HEARD_ARTIST])}) for c, p in zip(cases, chosen)]
    known = 5 * np.mean([c['x'][p, HEARD_ARTIST].mean() for c, p in zip(cases, chosen) if len(p)])
    # One value per person: the cuts of one person are not independent.
    print(f"{name:26} NDCG@5 {values.mean():.4f}  any hit {100 * np.mean([c['y'][p].any() for c, p in zip(cases, chosen)]):.1f}%  median listens {heard:.0f}  heard artists {known:.2f} of 5  new artists only {np.mean(others):.4f}  difference {interval(np.array([np.mean(v) for v in people.values()]))}", flush=True)


def baseline(cases, lam):
    chosen = [picks(c['x'][:, 0].astype(np.float64), c['sim'], lam) for c in cases]
    values = np.array([ndcg(p, c) for p, c in zip(chosen, cases)])
    off = np.abs(values - [c['now'] for c in cases]).max()
    assert off < 0.35 and np.mean([sorted(p) != sorted(c['picks']) for p, c in zip(chosen, cases)]) < 0.01, 'the choice differs from the app'
    line('present', values, chosen, cases)


if __name__ == '__main__':
    torch.set_num_threads(4)
    options = dict(a[2:].split('=', 1) for a in sys.argv if a.startswith('--'))
    sys.argv = [a for a in sys.argv if not a.startswith('--')]
    ranking = Path(options.get('file', Path(__file__).parent.parent / 'server' / 'data' / 'ranking.json'))
    cases, info = read(options.get('train', 'train-live'))
    lam = info['lambda']
    if sys.argv[1] == 'cv':
        baseline(cases, lam)
        groups = np.random.default_rng(1).permutation(max(c['person'] for c in cases) + 1) % 5
        rows = []
        for kind in KINDS:
            for l2 in (0.001, 0.003, 0.01):
                scores = [None] * len(cases)
                for g in range(5):
                    score = learn([c for c in cases if groups[c['person']] != g], kind, l2)
                    for i, c in enumerate(cases):
                        if groups[c['person']] == g:
                            scores[i] = score(c).astype(np.float64)
                for strength in (0.5, 1, 2, 4):
                    chosen = [picks(strength * s, c['sim'], lam) for s, c in zip(scores, cases)]
                    rows.append((np.array([ndcg(p, c) for p, c in zip(chosen, cases)]), f'{kind} {l2} {strength}', chosen))
        for values, name, chosen in sorted(rows, key=lambda r: -r[0].mean()):
            line(name, values, chosen, cases)
    elif sys.argv[1] == 'shipped':
        baseline(cases, lam)
        shipped = json.loads(ranking.read_text())
        old = [picks(sum(shipped[info['signals'][k]] * c['x'][:, k].astype(np.float64) for k in USED), c['sim'], lam) for c in cases]
        groups = np.random.default_rng(1).permutation(max(c['person'] for c in cases) + 1) % 5
        learned = [learn([c for c in cases if groups[c['person']] != g], 'linear', 0.01) for g in range(5)]
        new = [picks(2 * learned[groups[c['person']]](c).astype(np.float64), c['sim'], lam) for c in cases]
        a, b = (np.array([ndcg(p, c) for p, c in zip(chosen, cases)]) for chosen in (old, new))
        line('shipped values', a, old, cases)
        line('learned anew', b, new, cases)
        people = {}
        for c, d in zip(cases, b - a):
            people.setdefault(c['person'], []).append(d)
        print('anew - shipped', interval(np.array([np.mean(v) for v in people.values()])))
    elif sys.argv[1] == 'export':
        kind, l2, strength = sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
        assert kind == 'linear'
        score = learn(cases, kind, l2)
        weights = strength * score.net.line.weight[0].detach().numpy() / score.spread
        file = ranking
        file.write_text(json.dumps({info['signals'][k]: round(float(w), 4) for k, w in zip(USED, weights)}, indent=2) + '\n')
        print(file.read_text())
    else:
        kind, l2, strength = sys.argv[2], float(sys.argv[3]), float(sys.argv[4])
        score = learn(cases, kind, l2)
        print({s: round(float(w), 3) for s, w in zip(['walk', 'listens'] if kind == 'popular' else [info['signals'][k] for k in USED], score.net.line.weight[0].tolist())})
        for name in sys.argv[5:]:
            others, _ = read(name)
            print(name, len(others))
            baseline(others, lam)
            chosen = [picks(strength * score(c).astype(np.float64), c['sim'], lam) for c in others]
            line(f'{kind} {l2} {strength}', np.array([ndcg(p, c) for p, c in zip(chosen, others)]), chosen, others)
