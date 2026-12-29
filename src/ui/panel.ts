/**
 * The side panel. It shows one thing at a time: the recommendations (or both formulas side by side), the score of one song,
 * or my taste (docs 6.3, 6.4; onboarding docs chapter 5).
 */
import type { PreviewResponse } from '../api/types';
import {
  FEEDBACK, ME, SETTING_RANGES, type Breakdown, type Recommendation, type RelationKind, type Result, type Settings, type Strength, type TasteSong,
} from '../core/types';
import { fewOfSmall, smallGenreLabel } from '../core/small-genres';
import { h, setAttrs, svg, syncRows } from './dom';
import './feedback.css';
import './song.css';
import { eraLabel, genreLabel, reasonText, STRENGTH_LABELS, type Profile } from './profile';
import { createPreviewPlayer, type PreviewNow } from './preview';
import { pathTo } from './select';
import { num, percents, subtraction } from './text';
import { songFacts, type KnownSong } from './art';
import { tile } from './tile';

export type Formula = 'new' | 'old';
/** The three adjustment buttons of a recommendation row (live catalog docs 14). */
export type Tool = 'up' | 'down' | 'remove';
export type Page = 'list' | 'song' | 'me';

/** What is known about the listens to the song of the page. */
export interface Heard {
  /** How often it was listened to in this app: these can be taken out. */
  times: number;
  /** How often it is among the listens that a connected platform gave: these cannot. */
  imported: number;
  /** It is the latest listen of all. */
  latest: boolean;
  /** 들었어요 would record it now. */
  again: boolean;
}

export interface PanelView {
  page: Page;
  profile: Profile;
  history: readonly string[];
  /** How many listens are recorded; those that still wait for their songs are not in `history`. Left out, all are. */
  listens?: number;
  compare: boolean;
  /** The formula the graph shows; the red songs and the details follow it. */
  formula: Formula;
  /** old is null unless both are compared. */
  results: { new: Result; old: Result | null };
  selected: string | null;
  /** What the page of `selected` says about listening to it; null or left out without a page. */
  heard?: Heard | null;
  settings: Settings;
  /** Only stored songs were used, because an outside service had trouble. */
  degraded: boolean;
  /** Chosen small genres with few songs, and the big genre that filled the list (fewOfSmall); left out when there are none. */
  few?: ReturnType<typeof fewOfSmall>;
  /** Name of the chosen category (category.ts); null or left out for 종합. */
  category?: string | null;
  /** 취향 되감기 (rewind.ts): the list is one of earlier, to look at only; the line says which. */
  rewound?: string | null;
}

const names = (labels: string[]) => [...new Set(labels)].join('·');
const fewSmallText = (few: ReturnType<typeof fewOfSmall>) =>
  `${names(few.map(({ small }) => smallGenreLabel(small)))} 노래가 아직 적어서 가까운 ${names(few.map(({ big }) => genreLabel(big)))} 노래도 함께 추천했어요.`;

export interface PanelOptions {
  /** '추천 카테고리' (category.ts): stands above '추천 5곡', and only there. */
  categories?: HTMLElement;
  /** '뺀 곡' (removed.ts): stands below the list, before 계산 조절. */
  removed?: HTMLElement;
  song: (id: string) => KnownSong;
  /** Big and small genre of a song in words; null when unknown. */
  genre?: (id: string) => string | null;
  onSelect: (id: string, formula: Formula) => void;
  onBack: () => void;
  onMe: () => void;
  onRetake: () => void;
  onFormula: (formula: Formula) => void;
  onCompare: (on: boolean) => void;
  onListen: (id: string) => void;
  /** 기록에서 빼기: takes every listen to the song out that was made in this app. */
  onTakeOut?: (id: string) => void;
  onSetting: (key: keyof Settings, value: number) => void;
  onSettingDone: () => void;
  /** 위로 (-1) / 아래로 (1) on a row of the recommendations. Without it and onRemove there are no adjustment buttons. */
  onMove?: (id: string, step: -1 | 1) => void;
  /** × on a row: never recommend this song again. */
  onRemove?: (id: string) => void;
  /** The 10-second preview (design doc 13). Without it there are no play buttons. Never a listen. */
  preview?: (id: string, signal: AbortSignal) => Promise<PreviewResponse>;
  /** Called when the preview starts, moves on or stops (null); the play bar shows it. */
  onPreview?: (now: PreviewNow | null) => void;
  /** A short message of the preview player (no preview, failed); the play bar shows it too. */
  onPreviewMessage?: (text: string) => void;
}

const FORMULA_NAMES: Record<Formula, string> = { new: '새 공식', old: '옛 공식' };
const OLD_KNOWS_NO_TASTE = '옛 공식은 가입 취향을 몰라요.';
const MY_TASTE = '가입할 때 고른 취향';
const HEARTS: Record<Strength, string> = { 1: '♥\ufe0e', 2: '♥\ufe0e♥\ufe0e' };
const MOVED_UP = '위로 올린 곡';
/** Why a line rests on the artists (design: Korean non-idol songs). */
const RELATION_TEXTS: Record<RelationKind, string> = {
  artist: '같은 가수의 노래라서 이어졌어요.',
  member: '한쪽 노래에 연주나 노래로 참여한 가수의 노래라서 이어졌어요.',
  similar: '비슷한 가수의 노래라서 이어졌어요.',
};
export const TOOL_LABELS: Record<Tool, (title: string) => string> = {
  up: (title) => `'${title}' 한 칸 위로`,
  down: (title) => `'${title}' 한 칸 아래로`,
  remove: (title) => `'${title}' 추천에서 빼기`,
};
const ICONS: Record<Tool, string> = { up: 'M5 10l4-4 4 4', down: 'M5 8l4 4 4-4', remove: 'M5.5 5.5l7 7M12.5 5.5l-7 7' };

export const SONG_TEXTS = {
  listen: '들었어요',
  listenRec: '이 곡 들었어요',
  takeOut: '기록에서 빼기',
  times: (count: number) => `들은 기록 ${count}번`,
  imported: (count: number) => `연동해서 가져온 기록 ${count}번은 한 곡씩 뺄 수 없어요.`,
  latest: '방금 들은 곡',
  heard: '전에 들은 곡',
  fresh: '아직 듣지 않은 곡',
};

export function createPanel(options: PanelOptions) {
  const { song } = options;
  const player = options.preview
    ? createPreviewPlayer({ fetch: options.preview, title: (id) => song(id).title, onChange: options.onPreview, onMessage: options.onPreviewMessage })
    : null;
  const label = (id: string) => `${song(id).title} — ${song(id).artist}`;
  /** Name of a starting point: a listened song, or ME for the taste. */
  const nameOf = (id: string) => (id === ME ? MY_TASTE : id === FEEDBACK ? MOVED_UP : song(id).title);
  const tools = options.onMove && options.onRemove ? { move: options.onMove, remove: options.onRemove } : null;

  /** One adjustment button. aria-disabled (not disabled) at the ends, so the focus stays when a song reaches the top. */
  function toolButton(tool: Tool): HTMLButtonElement {
    const icon = svg('svg', { viewBox: '0 0 18 18', width: 18, height: 18, 'aria-hidden': 'true', focusable: 'false' });
    icon.append(svg('path', { d: ICONS[tool], fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }));
    const el = h('button', { type: 'button', class: `rec-tool rec-${tool}`, 'data-tool': tool }, icon);
    el.addEventListener('click', () => {
      const id = el.dataset.id;
      if (!id || !tools || el.getAttribute('aria-disabled') === 'true') return;
      if (tool === 'remove') tools.remove(id);
      else tools.move(id, tool === 'up' ? -1 : 1);
    });
    return el;
  }

  const button = (className: string, text: string, onClick: () => void) => {
    const el = h('button', { type: 'button', class: className }, text);
    el.addEventListener('click', onClick);
    return el;
  };
  const songRow = (id: string, ...end: (Node | string | null)[]) => [
    tile(id, song(id).cover), h('span', { class: 'names' }, h('span', { class: 'name' }, song(id).title), h('span', { class: 'artist' }, song(id).artist)), ...end,
  ];

  // ---- How much my taste counts -------------------------------------------

  /** Two parts of one bar: the taste, and all listens together. */
  function balance(tasteWeight: number, listens: number): HTMLElement[] {
    const [taste, heard] = percents([tasteWeight, 1 - tasteWeight]) as [string, string];
    const part = (share: number) => {
      const el = h('span');
      el.style.flexGrow = String(share);
      return el;
    };
    return [
      h('span', { class: 'balance-names' }, h('span', {}, '가입 취향 ', h('b', {}, taste)), h('span', {}, `들은 기록 ${listens}번 `, h('b', {}, heard))),
      h('span', { class: 'balance-bar', 'aria-hidden': 'true' }, part(tasteWeight), tasteWeight < 1 ? part(1 - tasteWeight) : null),
    ];
  }

  // ---- Recommendations ----------------------------------------------------

  const listTitle = h('h2', { tabindex: -1 }, '추천 5곡');
  /** Hidden from screen readers: the message above the graph and the slider of the rewind say the same. */
  const line = h('p', { class: 'panel-line', 'aria-hidden': 'true', hidden: true });
  let looking: string | null = null;
  let rewound: string | null = null;
  function writeLine(): void {
    line.textContent = rewound ?? looking ?? '';
    line.hidden = !line.textContent;
    line.classList.toggle('looking', rewound === null);
  }
  const balanceButton = h('button', { type: 'button', class: 'balance', title: '내 취향 보기' });
  balanceButton.addEventListener('click', options.onMe);
  const list = h('ol', { class: 'recs' });
  const shortage = h('p', { class: 'note' });
  const fewSmall = h('p', { class: 'note few-small', hidden: true });
  const savedOnly = h('p', { class: 'note degraded', hidden: true }, '음악 정보 서비스가 늦어서, 이미 모아 둔 노래로 추천했어요.');

  const formulaButtons = (['new', 'old'] as const).map((formula) => button('', FORMULA_NAMES[formula], () => options.onFormula(formula)));
  const columns = (['new', 'old'] as const).map((formula) => {
    const recs = h('ol', { class: 'recs', 'aria-label': `${FORMULA_NAMES[formula]} 추천` });
    const lack = h('p', { class: 'note' });
    return { recs, lack, el: h('div', {}, h('h3', {}, FORMULA_NAMES[formula]), recs, lack) };
  });
  const closeCompare = button('back', '추천 5곡', () => options.onCompare(false));
  const comparison = h('div', { class: 'comparison' },
    h('p', { class: 'note' }, '옛 공식은 함께 들은 횟수만 쓰고, 가장 강한 경로 하나만 봐요. 가입 취향은 몰라요.'),
    h('div', { class: 'switch-row' },
      h('span', { id: 'switch-label' }, '그래프에 표시할 공식'),
      h('div', { class: 'switch', role: 'group', 'aria-labelledby': 'switch-label' }, ...formulaButtons)),
    h('div', { class: 'columns' }, ...columns.map((column) => column.el)),
  );

  function fillList(target: HTMLElement, formula: Formula, recs: readonly Recommendation[], view: PanelView, other?: ReadonlySet<string>): void {
    const adjustable = tools !== null && target === list && formula === 'new';
    // Rows are made again when the buttons come or go (the list and the comparison share this code).
    if ([...target.children].some((li) => li.classList.contains('has-tools') !== adjustable)) target.replaceChildren();
    syncRows(target, recs, () => {
      const row = h('button', { type: 'button', class: 'rec-row' });
      row.addEventListener('click', () => options.onSelect(row.dataset.id!, formula));
      const play = player && target === list ? player.button() : null;
      const group = adjustable
        ? h('span', { class: 'rec-tools', role: 'group' }, h('span', { class: 'rec-steps' }, toolButton('up'), toolButton('down')), toolButton('remove'))
        : null;
      return h('li', { class: [play ? 'has-preview' : '', group ? 'has-tools' : ''].join(' ').trim() || null }, row, play, group);
    }, (item, rec, i) => {
      const row = item.firstElementChild as HTMLButtonElement;
      const play = item.querySelector<HTMLButtonElement>(':scope > .preview-play');
      const group = item.querySelector<HTMLElement>(':scope > .rec-tools');
      if (group) {
        const { title } = song(rec.id);
        group.setAttribute('aria-label', `'${title}' 순서 조정`);
        for (const el of group.querySelectorAll<HTMLButtonElement>('.rec-tool')) {
          const tool = el.dataset.tool as Tool;
          const end = (tool === 'up' && i === 0) || (tool === 'down' && i === recs.length - 1);
          el.dataset.id = rec.id;
          setAttrs(el, { 'aria-label': TOOL_LABELS[tool](title), title: TOOL_LABELS[tool](title), 'aria-disabled': end || view.rewound ? 'true' : null });
        }
      }
      if (play) player?.assign(play, rec.id);
      const mark = !other ? null : other.has(rec.id) ? '둘 다' : `${FORMULA_NAMES[formula]}만`;
      row.dataset.id = rec.id;
      setAttrs(row, {
        title: label(rec.id),
        'aria-current': view.formula === formula && view.selected === rec.id ? 'true' : null,
        'aria-disabled': view.rewound ? 'true' : null,
        'aria-label': `${rec.rank}위 ${label(rec.id)}${mark ? `, ${mark}` : ''}, 점수 ${num(rec.score, 3)}`,
      });
      const rank = h('b', { class: 'rank' }, String(rec.rank));
      row.replaceChildren(...(mark
        ? [rank, h('span', { class: 'names' }, h('span', { class: 'name' }, song(rec.id).title), h('span', { class: 'mark', 'data-mark': mark === '둘 다' ? 'both' : formula }, mark))]
        : [rank, ...songRow(rec.id, h('span', { class: 'score' }, num(rec.score, 3)))]) as Node[]);
    });
  }

  // ---- Sliders ------------------------------------------------------------

  const sliders = ([
    ['alpha', '들은 곡 가까이에서 찾기'], ['d', '최근 들은 곡 중시'], ['lambda', '점수 우선 (낮추면 다양하게)'],
  ] as const).map(([key, name]) => {
    const input = h('input', { type: 'range', id: `setting-${key}`, ...SETTING_RANGES[key] });
    const output = h('output', { for: input.id });
    input.addEventListener('input', () => options.onSetting(key, Number(input.value)));
    input.addEventListener('change', options.onSettingDone);
    return { key, input, output, el: h('div', { class: 'slider' }, h('label', { for: input.id }, name), output, input) };
  });
  const settings = h('details', { class: 'fold settings' }, h('summary', {}, '계산 조절'), ...sliders.map((s) => s.el));
  const openCompare = button('go', '옛 공식과 비교', () => options.onCompare(true));

  const listPage = h('section', { class: 'page recommendations' },
    options.categories ?? null, closeCompare, listTitle, line, balanceButton, list, comparison, shortage, fewSmall, savedOnly, h('div', { class: 'extras' }, options.removed ?? null, settings, openCompare));
  const letGo = () => { listPage.style.removeProperty('--held'); };
  settings.addEventListener('toggle', letGo);

  // ---- One song -----------------------------------------------------------

  const backToList = button('back', '추천 5곡', options.onBack);
  const songTitle = h('h2', { tabindex: -1 });
  const songArtist = h('p', { class: 'artist' });
  const songFactsLine = h('p', { class: 'song-facts' });
  const songGenre = h('p', { class: 'song-facts song-genre' });
  const songRank = h('p', { class: 'song-rank' });
  const songTile = h('div', { class: 'big-tile' });
  const songBody = h('div');
  const listen = h('button', { type: 'button', class: 'primary listen' }, SONG_TEXTS.listenRec);
  listen.addEventListener('click', () => options.onListen(listen.dataset.id!));
  listen.addEventListener('keydown', (e) => {
    if (e.repeat && (e.key === 'Enter' || e.key === ' ')) e.preventDefault();
  });
  const times = h('p', { class: 'times' });
  const takeOut = button('quiet take-out', SONG_TEXTS.takeOut, () => options.onTakeOut?.(listen.dataset.id!));
  const importedNote = h('p', { class: 'note' });
  const songHeard = h('div', { class: 'song-heard' }, times, takeOut, importedNote);
  const songPlay = player?.button() ?? null;
  const songFull = player?.link() ?? null;
  const songPage = h('section', { class: 'page details' },
    backToList, h('div', { class: 'song-head' }, songTile, h('div', {}, songRank, songTitle, songArtist, songGenre, songFactsLine)),
    player ? h('div', { class: 'song-actions' }, songPlay, songFull) : null, listen, songHeard, songBody);

  /** Steps that are unfolded; they stay so for the next song. */
  const unfolded = new Set<string>();

  function step(name: string, value: string, short: string, ...more: (Node | string | null)[]): HTMLElement {
    const fold = h('details', { class: 'fold', open: unfolded.has(name) },
      h('summary', {}, h('span', { class: 'step-name' }, name), h('b', {}, value), h('span', { class: 'step-short' }, short)),
      ...more.filter((n) => n !== null && n !== '').map((n) => (typeof n === 'string' ? h('p', { class: 'note' }, n) : n)));
    fold.addEventListener('toggle', () => { unfolded[fold.open ? 'add' : 'delete'](name); });
    return h('li', {}, fold);
  }

  /** A bar with its own two end labels, because every step has a different unit. */
  function scale(from: string, to: string, share: number): HTMLElement {
    const fill = h('span');
    fill.style.width = `${Math.min(1, Math.max(0, share)) * 100}%`;
    return h('div', { class: 'scale', 'aria-hidden': 'true' }, from, h('span', { class: 'bar' }, fill), to);
  }

  /** What the taste has to do with a song: its own reasons, or those of the taste song that its strongest connection starts with. */
  function tasteReason(id: string, { new: { tree, tasteSongs } }: PanelView['results'], { genres }: Profile): string {
    const find = (songId: string | undefined): TasteSong | undefined => tasteSongs.find((s) => s.id === songId);
    const own = find(id);
    if (own) return `${reasonText(own)} 고른 취향 곡이에요.`;
    const first = find(pathTo(tree, id)[1]);
    if (first) return `${reasonText(first)} 고른 취향 곡 ${song(first.id).title}에서 이어져요.`;
    return `고른 장르: ${(Object.keys(genres) as (keyof typeof genres)[]).map(genreLabel).join(', ')}`;
  }

  function newDetails(id: string, b: Breakdown, rank: number, dashed: boolean, view: PanelView): HTMLElement[] {
    const { link, tasteMultiplier, walk, combined, diversity } = b;
    const contributors = combined.shares.filter((s) => s.share > 0);
    const shares = contributors.slice(0, 3);
    const others = contributors.slice(3);
    const rest = others.reduce((sum, s) => sum + s.share, 0);
    const shareBar = h('span', { class: 'bar split' }, ...shares.map(({ share }) => {
      const part = h('span');
      part.style.width = `${share * 100}%`;
      return part;
    }));
    const shown = percents(others.length ? [...shares.map((s) => s.share), rest] : shares.map((s) => s.share));
    const shareList = h('ul', { class: 'shares' },
      ...shares.map((s, i) => h('li', {}, h('span', {}, nameOf(s.from)), h('b', {}, shown[i]!))),
      others.length ? h('li', {}, h('span', {}, `그 밖의 ${others.length}곳`), h('b', {}, shown.at(-1)!)) : null);
    const score = subtraction(diversity.relevance, diversity.finalScore);
    const reason = tasteReason(id, view.results, view.profile);
    const top = shares[0]!;
    const connection = link.kind === 'me'
      ? step('곡 사이 연결', num(link.weight, 2), '나와 바로 이어진 취향 곡이에요', scale('0', '1', link.weight),
        reason, '나에게서 뻗은 가장 강한 연결을 1로 본 세기예요.')
      : step('곡 사이 연결', num(link.w, 2), `${song(link.parent).title}에서 이어져요`, scale('0', '1', link.w),
        '가장 강한 연결에서 바로 앞 곡과의 세기예요.',
        dashed
          ? link.relation
            ? `${RELATION_TEXTS[link.relation.kind]} 가수 관계 ${num(link.relation.value, 2)}, 곡 정보(태그) 비슷함 ${num(link.tagSim, 2)}`
            : '함께 들은 데이터가 없어 곡 정보로만 연결했어요.'
          : `함께 들은 정도 ${num(link.coListen, 2)}, 곡 정보(태그) 비슷함 ${num(link.tagSim, 2)}`);
    return [
      h('div', { class: 'why' },
        h('p', { class: 'why-main' }, '가장 큰 영향을 준 것은 ', h('b', {}, nameOf(top.from)), ` (${shown[0]})`),
        h('p', { class: 'note' }, top.from === ME ? reason : top.from === FEEDBACK ? '추천 목록에서 위로 올린 곡이에요.' : '들은 곡이에요.')),
      h('h3', {}, '점수가 나온 과정'),
      h('ol', { class: 'steps' },
        connection,
        step('내 취향 반영', `×${num(tasteMultiplier, 2)}`, '태그가 내 취향과 비슷한 만큼', scale('×1', '×3', (tasteMultiplier - 1) / 2),
          '가입할 때 고른 장르와 들은 곡들에 태그가 비슷할수록 커지는 배율이에요.'),
        step('연관도', num(walk.value, 4), `${nameOf(walk.from)}에서 출발`,
          walk.from === ME || walk.from === FEEDBACK
            ? `${walk.from === ME ? '취향 곡들' : '위로 올린 곡들'}에서 출발해 노래 사이의 선을 따라 이리저리 옮겨 다닐 때 이 곡에 있을 확률이에요 (약 ${num(walk.value * 100, 1)}%). 높을수록 관련이 커요.`
            : `${song(walk.from).title}에서 출발해 노래 사이의 선을 따라 이리저리 옮겨 다닐 때 이 곡에 있을 확률이에요 (약 ${num(walk.value * 100, 1)}%). 높을수록 관련이 커요.`,
          walk.from === ME ? reason : null),
        step('여러 곡 종합', num(combined.value, 4), `영향을 준 ${contributors.length}곳을 합친 값`,
          h('div', { class: 'scale', 'aria-hidden': 'true' }, '0%', shareBar, '100%'), shareList,
          contributors.length > 1 ? '출발점마다 구한 연관도를 비중에 따라 합쳐요. 최근에 들은 곡일수록 비중이 커요. 그래서 연관도보다 작거나 클 수 있어요.' : null),
        ...(b.learned === undefined ? [] : [step('학습한 취향', `×${num(b.learned, 2)}`, b.learned >= 1 ? '들은 곡들과 잘 어울려요' : '들은 곡들과 조금 멀어요', null,
          '여러 사람이 함께 들은 기록을 학습한 결과로 후보의 순서를 조정해요. 1보다 크면 앞으로, 작으면 뒤로 가요. 내 기록은 학습에 쓰지 않아요.')]),
        step('다양성 조정', score.final, diversity.similarTo ? `감점 ${score.penalty}, 최종 점수` : '감점 없음, 최종 점수',
          diversity.similarTo
            ? `최종 점수 = 종합 점수를 후보끼리 비교하게 바꾼 ${score.relevance} − 감점 ${score.penalty}. 감점 원인: 먼저 뽑힌 ${song(diversity.similarTo).title}`
            : rank === 1
              ? '종합 점수가 가장 높아 가장 먼저 뽑혔어요. 후보끼리 견주려고 1위 곡의 점수를 계산 조절의 ‘점수 우선’ 값에 맞춰요.'
              : '먼저 뽑힌 곡과 겹치지 않아 감점이 없어요.',
          diversity.finalScore < 0 ? '감점이 더 크면 0보다 작아져요. 점수는 후보끼리 순서를 정하는 데만 써요.' : null),
        feedbackStep(b),
      ),
      h('p', { class: 'note' }, '항목을 누르면 설명이 나와요. 항목마다 단위가 달라 막대 길이를 서로 비교할 수 없어요.'),
    ];
  }

  /** (6) What the adjustments did to this song, or nothing when no change shows at two digits. */
  function feedbackStep({ feedback, tasteMultiplier }: Breakdown): HTMLElement | null {
    if (!feedback) return null;
    const lines: [string, string][] = [];
    const before = num(feedback.tasteMultiplierBefore, 2);
    const after = num(tasteMultiplier, 2);
    if (before !== after) lines.push(['취향 배율', `조정한 곡들의 태그 때문에 내 취향 반영이 ×${before}에서 ×${after}로 바뀌었어요.`]);
    const seed = percents([feedback.seedShare, 1 - feedback.seedShare])[0]!;
    if (feedback.seedShare > 0 && seed !== '0%') lines.push(['올린 곡', `종합 점수의 ${seed}는 위로 올린 곡에서 출발한 몫이에요.`]);
    if (num(feedback.penalty, 2) !== '1.00') lines.push(['내린 곡', `아래로 내린 곡이라 종합 점수에 ×${num(feedback.penalty, 2)}를 곱했어요.`]);
    if (feedback.manualOrder) lines.push(['순서', '직접 정한 순서에 따라 이 자리에 있어요.']);
    if (!lines.length) return null;
    return step('피드백 반영', `${lines.length}가지`, lines.map(([name]) => name).join(' · '),
      ...lines.map(([, text]) => text), '추천을 위아래로 옮기거나 뺀 것이 반영돼요. 전체 비중은 20%를 넘지 않아요.');
  }

  function oldDetails(rec: Recommendation, result: Result): HTMLElement[] {
    return [
      h('p', { class: 'old-score' }, '옛 점수 ', h('b', {}, num(rec.score, 4))),
      h('h3', {}, '가장 강한 연결'),
      h('ol', { class: 'path' }, ...pathTo(result.tree, rec.id).slice(1).map((id, i) =>
        h('li', {}, h('span', { class: 'name' }, song(id).title),
          h('span', { class: 'score' }, i ? `× ${num(result.tree.get(id)!.weight, 2)}` : '들은 곡, 1에서 시작')))),
      h('p', { class: 'note' }, `연결 세기를 위에서부터 차례로 곱한 값이 옛 점수예요. ${OLD_KNOWS_NO_TASTE} 5단계 점수 내역은 새 공식에만 있어요.`),
    ];
  }

  // ---- My taste -----------------------------------------------------------

  const backFromMe = button('back', '추천 5곡', options.onBack);
  const meTitle = h('h2', { tabindex: -1 });
  const meWeight = h('div');
  const meBody = h('div');
  const mePage = h('section', { class: 'page me' },
    backFromMe, meTitle, meWeight, button('secondary', '취향 다시 고르기', options.onRetake), meBody);

  function fillMe({ profile, history, listens = history.length, results: { new: { tasteWeight, tasteSongs } } }: PanelView): void {
    meTitle.textContent = `${profile.name}의 취향`;
    const chips = (items: [string, Strength | null][]) => h('ul', { class: 'chips' }, ...items.map(([name, strength]) =>
      h('li', { title: strength ? `${name}, ${STRENGTH_LABELS[strength]}` : name },
        strength ? h('span', { class: 'hearts', 'aria-hidden': 'true' }, HEARTS[strength]) : null, name,
        strength ? h('span', { class: 'sr-only' }, `, ${STRENGTH_LABELS[strength]}`) : null)));
    const choices = (of: Partial<Record<string, Strength>>, name: (key: string) => string) =>
      Object.entries(of).sort((a, b) => b[1]! - a[1]!).map(([key, strength]): [string, Strength] => [name(key), strength!]);
    const block = (name: string, content: HTMLElement) => h('div', { class: 'block' }, h('h3', {}, name), content);
    const none = () => h('p', { class: 'note' }, '고르지 않았어요.');
    const artists = choices(profile.artists, (id) => profile.artistNames[id] ?? id);
    meWeight.replaceChildren(
      h('p', { class: 'weight' }, '지금 추천에서 가입 취향의 비중 ', h('b', {}, percents([tasteWeight, 1 - tasteWeight])[0]!)),
      h('div', { class: 'balance' }, ...balance(tasteWeight, listens)),
      h('p', { class: 'note' }, '노래를 들을수록 들은 곡의 비중이 커져요. 가입 취향은 20% 아래로 내려가지 않아요.'),
    );
    meBody.replaceChildren(
      block('장르', chips(choices(profile.genres, (id) => genreLabel(id as Parameters<typeof genreLabel>[0])))),
      ...(profile.small?.length ? [block('세부 장르', chips(profile.small.map((id) => [smallGenreLabel(id), null])))] : []),
      block('가수', artists.length ? chips(artists) : none()),
      block('시대', profile.eras.length ? chips(profile.eras.map((id) => [eraLabel(id), null])) : none()),
      block(`취향 곡 ${tasteSongs.length}`, h('ul', { class: 'songs' }, ...tasteSongs.map((s) =>
        h('li', { title: label(s.id) }, tile(s.id, song(s.id).cover), h('span', { class: 'names' },
          h('span', { class: 'name' }, song(s.id).title), h('span', { class: 'artist' }, reasonText(s))),
        history.includes(s.id) ? h('span', { class: 'score' }, '들음') : null)))),
    );
  }

  // ---- Putting it together ------------------------------------------------

  const el = h('aside', { 'aria-label': '추천과 점수' }, listPage, songPage, mePage, player?.status ?? null);
  // Pages change under the pointer, so the second half of a double click must not press what appeared there.
  el.addEventListener('click', (e) => {
    if (e.detail > 1 && (e.target as Element).closest('button')) e.stopPropagation();
  }, { capture: true });

  let shownPage: Page | null = null;
  /** The recommendations of the last update. */
  let listed: ReadonlySet<string> = new Set();

  /** What the list is called: with the real number of songs, and without one while there are too few and more are looked for. */
  let named = { category: null as string | null, count: 5, compare: false };
  let isBusy = false;
  function writeNames(): void {
    const { category, count, compare } = named;
    const name = [category, '추천', count < 5 && (isBusy || !count) ? null : `${count}곡`].filter(Boolean).join(' ');
    listTitle.textContent = compare ? '공식 비교' : name;
    backToList.textContent = compare ? '공식 비교' : name;
    backFromMe.textContent = name;
  }

  function update(view: PanelView): void {
    const { page, compare, formula, results, history } = view;
    const category = view.category ?? null;
    const result = results[formula] ?? results.new;
    const recs = result.recommendations;
    listPage.hidden = page !== 'list';
    songPage.hidden = page !== 'song';
    mePage.hidden = page !== 'me';

    named = { category, count: recs.length, compare };
    writeNames();
    closeCompare.hidden = comparison.hidden = !compare;
    list.hidden = balanceButton.hidden = compare;
    if (options.categories) options.categories.hidden = compare;
    if (page !== 'list' || compare) letGo();
    // The old formula knows no categories: it is compared with 종합 only.
    openCompare.hidden = compare || category !== null;
    rewound = view.rewound ?? null;
    writeLine();
    setAttrs(listPage, { 'data-frozen': rewound !== null });
    setAttrs(balanceButton, { 'aria-disabled': rewound === null ? null : 'true' });
    openCompare.disabled = rewound !== null;
    for (const { input } of sliders) input.disabled = rewound !== null;
    balanceButton.replaceChildren(...balance(results.new.tasteWeight, view.listens ?? history.length));
    fillList(list, 'new', compare ? [] : recs, view);
    (['new', 'old'] as const).forEach((which, i) => {
      const mine = compare ? results[which]?.recommendations ?? [] : [];
      const others = results[which === 'new' ? 'old' : 'new']?.recommendations ?? [];
      const { recs: rows, lack } = columns[i]!;
      fillList(rows, which, mine, view, new Set(others.map((r) => r.id)));
      lack.textContent = mine.length >= 5 ? '' : mine.length ? `조건에 맞는 곡이 ${mine.length}곡뿐이에요.`
        : which === 'new' ? '추천할 곡을 찾지 못했어요.'
          : history.length ? '들은 곡에서 이어지는 곡을 찾지 못했어요.' : `${OLD_KNOWS_NO_TASTE} 노래를 하나 이상 들어야 추천할 수 있어요.`;
      formulaButtons[i]!.setAttribute('aria-pressed', String(formula === which));
    });
    savedOnly.hidden = !view.degraded;
    fewSmall.textContent = view.few?.length && !compare && !category ? fewSmallText(view.few) : '';
    fewSmall.hidden = !fewSmall.textContent;
    shortage.hidden = compare || recs.length >= 5;
    shortage.textContent = category
      ? recs.length ? `추천할 수 있는 ${category} 노래가 ${recs.length}곡뿐이에요.` : `추천할 수 있는 ${category} 노래가 없어요. 다른 카테고리를 고르거나 노래를 더 들어 보세요.`
      : recs.length ? `조건에 맞는 곡이 ${recs.length}곡뿐이에요.` : '추천할 곡을 찾지 못했어요. 취향을 다시 고르거나 다른 노래를 들어 보세요.';

    // The page of any song; for a recommended one also why it is recommended.
    const id = view.selected;
    if (page === 'song' && id !== null) {
      const rec = recs.find((r) => r.id === id);
      const { title, artist, cover } = song(id);
      const heard = view.heard ?? { times: 0, imported: 0, latest: false, again: true };
      songRank.textContent = !rec ? (heard.latest ? SONG_TEXTS.latest : heard.times || heard.imported ? SONG_TEXTS.heard : SONG_TEXTS.fresh)
        : formula === 'new' ? `${category ? `${category} ` : ''}추천 ${rec.rank}위` : `옛 공식 ${rec.rank}위`;
      songTitle.textContent = title;
      songArtist.textContent = artist;
      songGenre.textContent = options.genre?.(id) ?? '';
      songGenre.hidden = !songGenre.textContent;
      songFactsLine.textContent = songFacts(song(id));
      songFactsLine.hidden = !songFactsLine.textContent;
      songTile.replaceChildren(tile(id, cover));
      songBody.replaceChildren(...(!rec ? [] : rec.breakdown
        ? newDetails(rec.id, rec.breakdown, rec.rank, result.tree.get(rec.id)?.tagOnlyLink ?? false, view)
        : oldDetails(rec, result)));
      listen.dataset.id = id;
      listen.textContent = rec ? SONG_TEXTS.listenRec : SONG_TEXTS.listen;
      listen.hidden = !rec && !heard.again;
      songHeard.hidden = !heard.times && !heard.imported;
      times.textContent = SONG_TEXTS.times(heard.times);
      times.hidden = takeOut.hidden = !heard.times;
      importedNote.textContent = heard.imported ? SONG_TEXTS.imported(heard.imported) : '';
      importedNote.hidden = !heard.imported;
      if (songPlay) player?.assign(songPlay, id);
      if (songFull) player?.assignLink(songFull, id);
    }
    // A preview stops when its song leaves the recommendations. One that was never among them (a search result) plays on.
    const now = new Set([...results.new.recommendations, ...(results.old?.recommendations ?? [])].map((r) => r.id));
    if (player?.playing && listed.has(player.playing)) player.keepOnly(now);
    listed = now;
    if (page === 'me') fillMe(view);

    for (const { key, input, output } of sliders) {
      if (Number(input.value) !== view.settings[key]) input.value = String(view.settings[key]);
      output.textContent = view.settings[key].toFixed(2);
    }
    if (shownPage !== page) el.scrollTop = 0;
    shownPage = page;
  }

  return {
    el,
    update,
    /** The preview player, for the play bar; null without previews. */
    player,
    /** Marks the list of recommendations as being replaced: songs are being looked for. */
    busy(on: boolean): void {
      // Only the songs are busy for a screen reader: the categories above them can be used meanwhile.
      for (const songs of [list, comparison]) setAttrs(songs, { 'aria-busy': on ? 'true' : null });
      setAttrs(listPage, { 'data-busy': on });
      isBusy = on;
      writeNames();
    },
    /** On a phone the message above the graph is off the screen after a choice of the category: the same words below the heading. */
    looking(text: string | null): void {
      looking = text;
      writeLine();
    },
    /** Before another category is shown: on a phone the list page does not get shorter than it is now (category.css). */
    hold(): void {
      if (!listPage.hidden) listPage.style.setProperty('--held', `${listPage.offsetHeight}px`);
    },
    /** Moves the focus to the heading of the page, or back to the row of a song. */
    focus(id?: string): void {
      const row = id === undefined ? null : [...listPage.querySelectorAll<HTMLElement>('.recs .rec-row')].find((b) => b.dataset.id === id && !b.closest('[hidden]'));
      (row ?? (shownPage === 'list' ? listTitle : shownPage === 'song' ? songTitle : meTitle)).focus({ preventScroll: shownPage !== 'list' });
    },
    /**
     * After an adjustment: the same button of the song where it is now, else the button at `index`
     * (the row that took the place of a removed song), else the heading.
     */
    focusTool(id: string, tool: Tool, index = 0): void {
      const buttons = [...list.querySelectorAll<HTMLButtonElement>(`.rec-tool[data-tool="${tool}"]`)];
      const target = buttons.find((b) => b.dataset.id === id) ?? buttons[Math.min(index, buttons.length - 1)] ?? listTitle;
      target.focus({ preventScroll: true });
    },
  };
}
