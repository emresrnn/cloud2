import { describe, expect, it } from 'vitest';
import { MockProvider } from '../src/providers/mock/MockProvider.js';

function clock(start = Date.UTC(2026, 10, 5, 12)) {
  let t = start;
  return { now: () => t, tick: (ms: number) => (t += ms) };
}

describe('MockProvider', () => {
  for (const game of ['lol', 'cs2', 'valorant'] as const) {
    it(`${game}: has live, upcoming and finished matches`, async () => {
      const c = clock();
      const p = new MockProvider(game, { seed: 42, now: c.now });
      const list = await p.listMatches();
      const statuses = new Set(list.map((m) => m.status));
      expect(statuses).toEqual(new Set(['live', 'upcoming', 'finished']));
      for (const m of list.filter((x) => x.status === 'finished')) {
        expect(Math.max(m.teams[0].score, m.teams[1].score)).toBe(Math.ceil(m.bestOf / 2));
        expect(m.winner).toBeDefined();
      }
    });

    it(`${game}: live data moves forward with time`, async () => {
      const c = clock();
      const p = new MockProvider(game, { seed: 7, now: c.now });
      const live = (await p.listMatches()).find((m) => m.status === 'live')!;
      const before = await p.getMatch(live.id);
      c.tick(30_000);
      const after = await p.getMatch(live.id);
      expect(before!.live).toBeTruthy();
      expect(JSON.stringify(after!.live)).not.toEqual(JSON.stringify(before!.live));
      expect(after!.live!.players).toHaveLength(10);
    });
  }

  it('cs2: map score always matches the round history', async () => {
    const c = clock();
    const p = new MockProvider('cs2', { seed: 3, now: c.now });
    const live = (await p.listMatches()).find((m) => m.status === 'live')!;
    c.tick(60_000);
    const d = await p.getMatch(live.id);
    const f = d!.live!;
    if (f.kind !== 'shooter') throw new Error('expected shooter frame');
    const wins0 = f.rounds.filter((r) => r.winner === 0).length;
    const wins1 = f.rounds.filter((r) => r.winner === 1).length;
    expect([wins0, wins1]).toEqual([f.teams[0].score, f.teams[1].score]);
  });

  it('keeps the schedule full and records player history', async () => {
    const c = clock();
    const p = new MockProvider('valorant', { seed: 11, now: c.now });
    c.tick(3 * 3600_000);
    const list = await p.listMatches();
    expect(list.filter((m) => m.status === 'upcoming').length).toBeGreaterThanOrEqual(4);
    const finished = list.find((m) => m.status === 'finished')!;
    const team = await p.getTeam(finished.teams[0].team.id);
    const player = await p.getPlayer(team!.roster[0].id);
    expect(player!.recent.length).toBeGreaterThan(0);
    expect(player!.recent[0].stats).toHaveProperty('ACS');
  });
});
