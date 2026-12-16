# Scoreline

A plain, fast esports match tracker for **League of Legends, CS2 and Valorant**. It shows live data for each match, has a page for every player and team, and gives each match its own chat.

- Live match pages update over WebSockets: LoL gold graph, objectives and 5v5 stats; CS2 and Valorant round history and K/D/A, ADR or ACS.
- Player pages show the player's recent matches and per-match stats, plus a link to their live match if they're playing now.
- Every match has a chat room. Accounts use email and password, and mods can delete messages. Users can report messages, and there's a rate limit.
- Data comes from a different source per game, picked for cost and depth. With no keys set, a built-in simulator produces realistic live matches.

## Run it

On Windows, double-click **`start.bat`**. It installs everything on the first run, builds the site and opens http://localhost:3001.

Manually:

```bash
npm install
cp .env.example .env   # optional, add keys here
npm run dev            # server on :3001, web on http://localhost:5173
```

Production: `npm run build && npm start`. The server serves the built web app at http://localhost:3001.

Tests: `npm test` (unit and API tests) and `node scripts/smoke.cjs http://localhost:3001` (a browser test against a running server; it needs Playwright).

## Troubleshooting

- **Which address do I open?** With `start.bat` or `npm start`, open http://localhost:3001. With `npm run dev`, open http://localhost:5173 (port 3001 is only the API then). The server prints the right address when it starts.
- **Ports:** set `PORT` (server) and `WEB_PORT` (dev web server) in `.env`. If a port is taken, the server says so and exits.
- **All data says "Simulator":** that's expected without API keys. Add keys to `.env` for real matches.

## Data sources

| Game | Source | What you get | Cost |
|---|---|---|---|
| LoL | lolesports.com API and live stats feed (`LOLESPORTS_API_KEY`) | Schedule, live gold, kills, towers, dragons, barons, plus per-player KDA, CS, gold and items | Free (unofficial) |
| CS2 / Valorant | GRID Open Access (`GRID_API_KEY`) | Schedule, map scores, round history, per-player K/D/A | Free (signup) |
| CS2 / Valorant | PandaScore free tier (`PANDASCORE_TOKEN`) | Schedule, results, map scores | Free (signup) |
| any | Simulator | Everything, made up | - |

The server picks a source per game in `server/src/providers/registry.ts`. When a source stops responding, the page keeps the last good data and labels it as stale.

## Adding a game

1. Add the id to `GameId` and `GAMES` in `shared/src/index.ts`.
2. Write a provider in `server/src/providers/<name>/` that implements `GameProvider` (`server/src/providers/types.ts`) and normalizes into the shared types. Use the `LolFrame` or `ShooterFrame` frame shape, or add a new frame kind and a panel in `web/src/components/`.
3. Register it in `registry.ts`, and add teams to `providers/mock/data.ts` so the simulator covers it.

## Layout

```
shared/   types shared by server and web
server/   Fastify, Socket.IO, SQLite (users, sessions, chat)
  src/providers/   lol, grid, pandascore, mock (simulator)
  src/live/        LiveHub: one poller per watched match, shared by every viewer
web/      React and Vite, plain CSS, light and dark theme
```
