import { start } from '@modaragna/service-kit';
import { config } from './config.js';
import { buildApp } from './app.js';

const ctx = await buildApp(config());
await start(ctx);
