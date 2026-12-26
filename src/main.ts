import { createApiClient } from './api/client.ts';
import { startApp } from './ui/app';
import './ui/style.css';

const root = document.getElementById('app');
if (root) startApp(root, createApiClient());
