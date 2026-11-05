import { buildApp } from './app.js';
import { openDb } from './db/db.js';
import { createRegistry } from './providers/registry.js';

const providers = createRegistry();
const { app } = await buildApp({
  db: openDb(),
  providers,
  secureCookies: process.env.NODE_ENV === 'production',
});

for (const [game, p] of providers) app.log.info(`${game}: ${p.source}`);

const port = Number(process.env.PORT ?? 3001);
await app.listen({ port, host: process.env.HOST ?? '0.0.0.0' });
