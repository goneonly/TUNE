// The server: /api/*, and the screen (Vite in --dev, dist/ otherwise) on one port. 127.0.0.1 only (design doc 3.3), unless it is deployed (deploy.ts).
import http from 'node:http';
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createCacheKeeper, createStats } from './cache.ts';
import { createCatalog } from './catalog.ts';
import { cacheLimits, MAX_WAITING } from './config.ts';
import { createConnectService } from './connect.ts';
import { createCoverService } from './covers.ts';
import { importBootstrap, openDb } from './db.ts';
import type { Bootstrap } from './db.ts';
import { createRecapService } from './platform-recap.ts';
import { readSite, SMALL_CACHE } from './deploy.ts';
import { createPoolService } from './pool.ts';
import { createPreviewService } from './preview.ts';
import { createApi, createStatic } from './routes.ts';
import { createSearch } from './search.ts';
import { loadFamous } from './famous.ts';
import { loadRanking } from './ranking.ts';
import { artistNamesOf } from './same-artist.ts';
import { smallSeedsOf } from './small-seeds.ts';
import { loadTasteModel } from './taste-model.ts';
import { createUpstream } from './upstream.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const dev = process.argv.includes('--dev');
const port = Number(process.env.PORT ?? 5173);
const site = readSite(process.env, dev);
const dataDir = resolve(site.dataDir ?? `${root}.data`);

if (!dev && !existsSync(`${root}dist/index.html`)) {
  console.error('dist/ 가 없어요. 먼저 npm run build 를 실행하세요. (개발 중에는 npm run dev)');
  process.exit(1);
}

const bootstrap = JSON.parse(readFileSync(new URL('./data/bootstrap.json', import.meta.url), 'utf8')) as Bootstrap;
const db = openDb(`${dataDir}/catalog.db`);
const added = importBootstrap(db, bootstrap);
if (added > 0) console.log(`기본 노래 ${added}곡을 넣었어요.`);

const limits = cacheLimits(site.open ? { ...SMALL_CACHE, ...process.env } : process.env);
const stats = createStats();
const upstream = createUpstream({ log: (line) => console.log(line), ...(site.open ? { maxWaiting: MAX_WAITING } : {}) });
const model = loadTasteModel(fileURLToPath(new URL('./data/taste-model.bin', import.meta.url)), process.env, (line) => console.log(line));
const ranking = model && loadRanking(fileURLToPath(new URL('./data/ranking.json', import.meta.url)), process.env, (line) => console.log(line));
const catalog = createCatalog({ db, upstream, genreSeeds: bootstrap.genreSeeds, smallSeeds: smallSeedsOf(bootstrap), artistNames: artistNamesOf(bootstrap.songs), stats, model, ranking });
const covers = createCoverService({ db, dir: `${dataDir}/covers`, log: (line) => console.log(line), capBytes: limits.coverBytes, stats });
// The shipped songs and the songs that stand for a genre are never removed from the cache.
const cache = createCacheKeeper({
  db, stats, dbBytes: limits.dbBytes, covers, log: (line) => console.log(line),
  keep: [...bootstrap.songs.map((song) => song.id), ...Object.values(bootstrap.genreSeeds).flat()],
});
cache.check();
console.log(cache.summary());
const stopCache = cache.start();
const handleApi = createApi({
  catalog, search: createSearch(catalog, loadFamous(fileURLToPath(new URL('./data/famous.json', import.meta.url)))), pool: createPoolService(catalog), preview: site.previews ? createPreviewService({ db, upstream, stats }) : undefined,
  covers, cache, site, connect: createConnectService({ catalog, upstream }), recaps: createRecapService({ catalog, upstream }),
});

const server = http.createServer();
if (dev) {
  const { createServer: createVite } = await import('vite');
  const vite = await createVite({ root, appType: 'spa', server: { middlewareMode: true, hmr: { server } } });
  server.on('request', (req, res) => (req.url?.startsWith('/api/') ? void handleApi(req, res) : vite.middlewares(req, res)));
  server.on('close', () => { void vite.close(); });
} else {
  const serveStatic = createStatic(`${root}dist`, site);
  server.on('request', (req, res) => (req.url?.startsWith('/api/') ? void handleApi(req, res) : serveStatic(req, res)));
}

server.on('error', (error: NodeJS.ErrnoException) => {
  if (error.code === 'EADDRINUSE') {
    console.error(`포트 ${port}을 이미 쓰고 있어요. 다른 창에서 실행 중인지 확인하거나 PORT=${port + 1} npm run dev로 실행하세요.`);
    db.close();
    process.exit(1);
  }
  throw error;
});

let stopping = false;
function stop() {
  if (stopping) return;
  stopping = true;
  stopCache();
  console.log(cache.summary());
  upstream.close();
  server.closeAllConnections();
  server.close(() => { db.close(); process.exit(0); });
  setTimeout(() => { db.close(); process.exit(0); }, 3000).unref();
}
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

server.listen(port, site.listen, () => {
  if (site.open) {
    console.log(`인터넷에 열렸어요: ${[...site.hosts].join(', ') || '주소가 아직 없어요. 도메인을 만든 뒤 다시 배포하세요'} (포트 ${port}, 저장 위치 ${dataDir}, 미리듣기 ${site.previews ? '켬' : '끔'})`);
    if (!site.dataDir) console.warn('볼륨이 없어요. 다시 배포하면 받아 둔 노래가 지워져요.');
  } else console.log(`http://127.0.0.1:${port}  (${dev ? '개발' : '배포'} 모드, 저장 위치 ${dataDir})`);
  // The listen counts of the shipped songs arrive in the background, so that the first pool does not wait for them.
  void catalog.loadListens(bootstrap.songs.map((song) => song.id), 'background').catch(() => {});
});
