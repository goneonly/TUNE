/** The full-screen view before the first graph: while the first songs are being fetched, and when that fails (design doc 7.3). */
import { checkHint } from '../api/place';
import type { ApiError } from '../api/types';
import { h } from './dom';

export const STARTUP_FAILED = `노래를 불러올 수 없어요. ${checkHint()}`;
/** For a server that answered with an error: it is running, so it is not asked about. */
const STARTUP_ERROR = '노래를 불러올 수 없어요.';

export function createStartup(onRetry: () => void) {
  const title = h('h1', { tabindex: -1 });
  const detail = h('p', { class: 'startup-detail' });
  const retry = h('button', { type: 'button', class: 'primary' }, '다시 시도');
  const dots = h('div', { class: 'dots', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'));
  const el = h('section', { class: 'startup', role: 'status', 'aria-live': 'polite', hidden: true }, dots, title, detail, retry);
  retry.addEventListener('click', onRetry);

  return {
    el,
    /** Waiting for the songs. */
    loading(): void {
      title.textContent = '노래를 불러오고 있어요';
      detail.textContent = '';
      retry.hidden = true;
      dots.hidden = false;
      el.dataset.state = 'loading';
      el.hidden = false;
    },
    /** The songs did not come. A server that is not there needs no further words; any other trouble adds its own message. */
    failed(error: ApiError): void {
      title.textContent = error.code === 'offline' ? STARTUP_FAILED : STARTUP_ERROR;
      detail.textContent = error.code === 'offline' ? '' : error.message;
      retry.hidden = false;
      dots.hidden = true;
      el.dataset.state = 'failed';
      el.hidden = false;
      retry.focus();
    },
    hide(): void {
      el.hidden = true;
    },
    get visible(): boolean {
      return !el.hidden;
    },
  };
}
