/** Whether the page comes from this computer (npm run dev, npm start) or from the internet (docs/deploy.md). */
export const atHome = (host: string = globalThis.location?.hostname ?? 'localhost') => host === 'localhost' || host === '127.0.0.1' || host === '';

/** What to look at when the server cannot be reached. Only somebody with the server on their own computer can look after it. */
export const checkHint = (host?: string) => (atHome(host) ? '서버가 실행 중인지 확인해 주세요.' : '인터넷 연결을 확인하고 잠시 뒤에 다시 시도해 주세요.');
