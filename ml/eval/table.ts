// Prints the tables of docs/impl/dl/results.md from ml/runs. Run: node ml/eval/table.ts [runs folder]
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

interface Numbers { ndcg: number; recall: number; anyHit: number; artists: number; likeness: number; medianListens: number; differentSongs: number }
interface Interval { mean: number; low: number; high: number }
interface Segment {
  cases: number; canBeJudged: boolean; pool: number; ceiling: number; methods: Record<string, Numbers>;
  seeds: Record<string, { average: Numbers; ndcgLow: number; ndcgHigh: number }>; differences: Record<string, Interval>;
}
const runs = process.argv[2] ?? fileURLToPath(new URL('../runs', import.meta.url));
const read = <T>(name: string) => JSON.parse(readFileSync(`${runs}/${name}`, 'utf8')) as T;
const val = read<{ val: Record<string, Segment>; valUnremoved: Segment; presentGrid: Record<string, number>[]; mixedGrid: Record<string, number>[]; wideGrid: Record<string, number | string>[] }>('val.json');
const time = existsSync(`${runs}/time.json`) ? read<Record<string, { median: number }>>('time.json') : {};
const NAMES: [string, string][] = [['popular', '① 인기순'], ['old', '② 옛 공식'], ['present', '③ 지금 공식(기본값)'], ['tuned', "③' 지금 공식(맞춘 값)"], ['vectors', '④ 벡터만'], ['mixed', '⑤ 섞은 것']];
const PARTS: [string, string][] = [['all', '전체'], ['kr', '한국 노래 절반 이상'], ['krAny', '한국 노래 1곡 이상'], ['notKr', '한국 노래 없음'], ['last10', '마지막 10번만'], ['last3', '마지막 3번만']];
const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
const head = (cells: string[]) => [row(cells), row(cells.map(() => '---'))].join('\n');
const signed = (x: number) => `${x >= 0 ? '+' : ''}${x.toFixed(4)}`;

function print(title: string, segments: Record<string, Segment>) {
  console.log(`\n## ${title}`);
  for (const [key, label] of PARTS) {
    const s = segments[key];
    if (!s) continue;
    console.log(`\n### ${label} (${s.cases}명, 노래 모음 평균 ${s.pool.toFixed(0)}곡, 정답이 모음에 든 비율 ${(100 * s.ceiling).toFixed(1)}%)${s.canBeJudged ? '' : ' — 판단할 수 없음(30명 미만)'}\n`);
    console.log(head(['방식', 'NDCG@5', '시작값 폭', 'Recall@5', '한 곡이라도 맞힌 사람', '가수 수', '태그 유사도', '청취 수 중앙값', '서로 다른 곡', '시간(ms)']));
    for (const [method, name] of NAMES) {
      const seeds = s.seeds[method];
      const n = seeds?.average ?? s.methods[method];
      if (!n) continue;
      console.log(row([name, n.ndcg.toFixed(4), seeds ? `${seeds.ndcgLow.toFixed(4)}~${seeds.ndcgHigh.toFixed(4)}` : '-', n.recall.toFixed(4), `${(100 * n.anyHit).toFixed(1)}%`,
        n.artists.toFixed(2), n.likeness.toFixed(3), Math.round(n.medianListens), Math.round(n.differentSongs), time[method]?.median.toFixed(1) ?? '-']));
    }
    console.log();
    for (const [name, d] of Object.entries(s.differences)) console.log(`- ${name}: ${signed(d.mean)} (${signed(d.low)} ~ ${signed(d.high)})`);
  }
}
print('val', val.val);
print('val, 들은 곡을 빼지 않았을 때', { all: val.valUnremoved });
if (existsSync(`${runs}/test.json`)) {
  const test = read<{ test: Record<string, Segment>; extra: unknown }>('test.json');
  print('test', test.test);
  console.log('\nextra', JSON.stringify(test.extra));
}
const top = (grid: Record<string, number | string>[], key: string) => [...grid].sort((a, b) => Number(b[key]) - Number(a[key])).slice(0, 8).map((g) => JSON.stringify(g)).join('\n');
console.log(`\n## grids\n${top(val.presentGrid, 'ndcg')}\n\n${top(val.mixedGrid, 'ndcg')}\n\n${top(val.wideGrid, 'ceiling')}`);
