// Imported first by every server test: a test must never reach a real service (design doc 9.1).
// The real check is `npm run smoke`.
const blocked = () => { throw new Error('A test tried to call the real network. Inject a fake fetch.'); };
globalThis.fetch = blocked as unknown as typeof fetch;
