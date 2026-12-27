/**
 * 취향 되감기 (design doc 22): the button below the graph and the slim control that stands in place of that row while it is on.
 * It knows only steps (0 = right after signing up .. count = now); app.ts calculates and draws them. Only a view: nothing is saved or sent.
 */
import './rewind.css';
import { h, setAttrs } from './dom';

/** Each step is shown this long while it plays. */
export const REWIND_STEP_MS = 1200;
/** ▶ plays at most this many of the latest listens. */
export const REWIND_MOST = 30;

export const REWIND_TEXTS = {
  /** On a phone only the second part fits (rewind.css). */
  button: ['추천 ', '변화 보기'],
  title: '노래를 하나씩 들을 때마다 추천이 어떻게 바뀌었는지 봐요',
  none: '아직 들은 노래가 없어서 볼 변화가 없어요. 노래를 들으면 쓸 수 있어요.',
  group: '추천 변화 보기',
  start: '가입 직후',
  now: '지금',
  slider: '몇 번째 노래까지 들었을 때',
  play: '차례로 보기',
  pause: '멈추기',
  close: '닫기',
  step: (n: number, title: string, artist: string) => `${n}번째: ${title} - ${artist}`,
  skipped: '(지금 모음에 없어 건너뛰어요)',
  honest: '지금 노래 모음으로 다시 계산한 모습이에요',
  missing: (songs: number) => `모음에 없는 ${songs}곡은 뺐어요`,
  /** The line in the panel. */
  panel: (n: number) => (n ? `${n}번째 노래까지 들었을 때의 추천` : '가입 직후의 추천'),
  opened: '추천 변화 보기를 열었어요. 노래를 누르거나 추천을 바꾸는 것은 닫을 때까지 쉬어요.',
  closed: '지금으로 돌아왔어요.',
};

export interface RewindOptions {
  /** The words of step n >= 1, and whether its song is not in the pool. */
  describe: (n: number) => { text: string; missing: boolean };
  /** The button was pressed; the app answers with open(), or not. */
  onOpen: () => void;
  /** Pressed although there is nothing to go back to. */
  onNothing: () => void;
  onStep: (at: number) => void;
  /** The slider was let go, or playing stopped. */
  onRest: () => void;
  onClose: () => void;
}

export function createRewind({ describe, onOpen, onNothing, onStep, onRest, onClose }: RewindOptions) {
  const button = h('button', { type: 'button', class: 'quiet rewind-button', 'aria-label': REWIND_TEXTS.button.join(''), title: REWIND_TEXTS.title },
    h('span', { class: 'rewind-long' }, REWIND_TEXTS.button[0]), REWIND_TEXTS.button[1]);
  const play = h('button', { type: 'button', class: 'rewind-play' });
  const slider = h('input', { type: 'range', min: 0, step: 1, 'aria-label': REWIND_TEXTS.slider });
  const text = h('p', { class: 'rewind-step', 'aria-hidden': 'true' });
  const note = h('p', { class: 'note' });
  const close = h('button', { type: 'button', class: 'quiet rewind-close' }, REWIND_TEXTS.close);
  const el = h('div', { class: 'rewind', role: 'group', 'aria-label': REWIND_TEXTS.group, hidden: true },
    play,
    h('div', { class: 'rewind-track' }, h('span', { 'aria-hidden': 'true' }, REWIND_TEXTS.start), slider, h('span', { 'aria-hidden': 'true' }, REWIND_TEXTS.now)),
    h('div', { class: 'rewind-words' }, text, note), close);

  let on = false;
  let count = 0;
  let at = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let playing = false;

  function write(): void {
    const { text: words, missing } = at ? describe(at) : { text: REWIND_TEXTS.start, missing: false };
    const line = missing ? `${words} ${REWIND_TEXTS.skipped}` : words;
    text.textContent = line;
    text.title = line;
    slider.value = String(at);
    setAttrs(slider, { 'aria-valuetext': at && at === count ? `${REWIND_TEXTS.now}, ${line}` : line });
    play.textContent = playing ? '❚❚' : '▶\ufe0e';
    const name = playing ? REWIND_TEXTS.pause : REWIND_TEXTS.play;
    setAttrs(play, { 'aria-label': name, title: name });
  }

  function go(next: number): void {
    if (next === at) return;
    at = next;
    write();
    onStep(at);
  }

  function pause(): void {
    clearTimeout(timer);
    if (!playing) return;
    playing = false;
    write();
  }

  /** A song that is not in the pool changes nothing, so playing passes over it. The last step is always shown. */
  function advance(): void {
    let next = at + 1;
    while (next < count && describe(next).missing) next++;
    go(next);
    if (at < count) timer = setTimeout(advance, REWIND_STEP_MS);
    else {
      pause();
      onRest();
    }
  }

  play.addEventListener('click', () => {
    if (playing) {
      pause();
      onRest();
      return;
    }
    playing = true;
    write();
    const first = Math.max(0, count - REWIND_MOST);
    go(at >= count ? first : Math.max(at, first));
    timer = setTimeout(advance, REWIND_STEP_MS);
  });
  slider.addEventListener('input', () => {
    // Stopping writes the step that was playing back into the slider.
    const next = Number(slider.value);
    pause();
    go(next);
  });
  slider.addEventListener('change', onRest);
  close.addEventListener('click', onClose);
  button.addEventListener('click', () => (button.getAttribute('aria-disabled') === 'true' ? onNothing() : onOpen()));
  document.addEventListener('keydown', (e) => {
    // Escape in a window, a menu or the search belongs to that.
    if (!on || e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (e.target instanceof Element && e.target.closest('.search, .profile')) return;
    onClose();
  });

  return {
    button,
    el,
    get on(): boolean { return on; },
    /** How many listens the shown graph has behind it. */
    get at(): number { return at; },
    /** Whether there is anything to go back to. Not `disabled`, so that the reason can be reached. */
    available(yes: boolean): void {
      setAttrs(button, { 'aria-disabled': yes ? null : 'true', title: yes ? REWIND_TEXTS.title : REWIND_TEXTS.none });
    },
    /** `missing`: how many songs of the listens are not in the pool. `height`: of the row it stands for. Starts at now. */
    open(listens: number, missing: number, height: number): void {
      el.style.setProperty('--row', `${height}px`);
      on = true;
      count = at = listens;
      slider.max = String(count);
      note.textContent = `${REWIND_TEXTS.honest}${missing ? ` · ${REWIND_TEXTS.missing(missing)}` : ''}`;
      note.title = note.textContent;
      write();
      el.hidden = false;
    },
    /** Ends it, whoever asked. True when the focus was in the control. */
    close(): boolean {
      const had = el.contains(document.activeElement);
      pause();
      on = false;
      el.hidden = true;
      return had;
    },
    focus: () => slider.focus(),
  };
}
