import { createApiClient } from './api/client.ts';
import { startApp } from './ui/app';
import './ui/style.css';

const root = document.getElementById('app');
const api = createApiClient();
// The server says so in the page when it plays no previews (docs/deploy.md): then there are no play buttons at all.
if (document.documentElement.dataset.previews === 'off') delete api.preview;
if (root) startApp(root, api);
