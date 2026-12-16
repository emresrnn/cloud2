import { buildApp } from './app.js';
import { openDb } from './db/db.js';
import { createRegistry } from './providers/registry.js';

const dev = process.argv.includes('--dev');
const providers = createRegistry();
const { app } = await buildApp({
  db: openDb(),
  providers,
  secureCookies: process.env.NODE_ENV === 'production',
});

const port = Number(process.env.PORT ?? 3001);
const webPort = Number(process.env.WEB_PORT ?? 5173);

// "::" accepts IPv4 and IPv6, so http://localhost works on every OS.
// Fall back to IPv4 only where IPv6 is disabled.
try {
  await app.listen({ port, host: process.env.HOST ?? '::' });
} catch (err) {
  if (process.env.HOST || (err as NodeJS.ErrnoException).code === 'EADDRINUSE') {
    if ((err as NodeJS.ErrnoException).code === 'EADDRINUSE') {
      console.error(`Port ${port} is already in use. Change PORT in .env or close the other program.`);
      process.exit(1);
    }
    throw err;
  }
  await app.listen({ port, host: '0.0.0.0' });
}

const names: Record<string, string> = { lol: 'LoL', cs2: 'CS2', valorant: 'Valorant' };
const sources = [...providers].map(([game, p]) => `${names[game] ?? game} ${p.source}`).join(' · ');
console.log(
  [
    '',
    '  Scoreline is running',
    dev
      ? `  Open:  http://localhost:${webPort}   (API on port ${port})`
      : `  Open:  http://localhost:${port}`,
    `  Data:  ${sources}`,
    '',
  ].join('\n'),
);
