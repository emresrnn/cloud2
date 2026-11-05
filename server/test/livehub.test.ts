import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MatchDetail } from '@esp/shared';
import { LiveHub } from '../src/live/LiveHub.js';
import type { GameProvider } from '../src/providers/types.js';

function fakeProvider(detail: () => MatchDetail | Promise<MatchDetail>) {
  const getMatch = vi.fn(async () => detail());
  const p: GameProvider = {
    game: 'cs2',
    source: 'fake',
    pollIntervalMs: 1000,
    listMatches: async () => [],
    getMatch,
    getPlayer: async () => null,
    getTeam: async () => null,
  };
  return { p, getMatch };
}

const base = (score: number): MatchDetail => ({
  id: 'x',
  game: 'cs2',
  league: 'L',
  bestOf: 3,
  status: 'live',
  startTime: '2026-01-01T00:00:00Z',
  teams: [
    { team: { id: 'a', name: 'A', code: 'A' }, score },
    { team: { id: 'b', name: 'B', code: 'B' }, score: 0 },
  ],
  maps: [],
  live: { kind: 'shooter', mapNumber: 1, updatedAt: new Date().toISOString(), mapName: 'Nuke', round: 1, teams: [{ score, side: 'CT' }, { score: 0, side: 'T' }], rounds: [], players: [] },
  source: 'fake',
  coverage: 'full',
});

afterEach(() => vi.useRealTimers());

describe('LiveHub', () => {
  it('shares one poller between viewers and stops after the last leaves', async () => {
    vi.useFakeTimers();
    const { p, getMatch } = fakeProvider(() => base(0));
    const emit = vi.fn();
    const hub = new LiveHub(new Map([['cs2', p]]), emit);
    await hub.join('s1', 'cs2', 'x');
    await hub.join('s2', 'cs2', 'x');
    expect(getMatch).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(3000);
    expect(getMatch).toHaveBeenCalledTimes(4);
    hub.leave('s1', 'cs2', 'x');
    hub.leaveAll('s2');
    expect(hub.stats()).toEqual([]);
    await vi.advanceTimersByTimeAsync(5000);
    expect(getMatch).toHaveBeenCalledTimes(4);
  });

  it('emits only when data changes and marks stale on errors', async () => {
    vi.useFakeTimers();
    let score = 0;
    let fail = false;
    const { p } = fakeProvider(() => {
      if (fail) throw new Error('down');
      return base(score);
    });
    const emit = vi.fn();
    const hub = new LiveHub(new Map([['cs2', p]]), emit);
    await hub.join('s1', 'cs2', 'x');
    expect(emit).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1000);
    expect(emit).toHaveBeenCalledTimes(1);
    score = 1;
    await vi.advanceTimersByTimeAsync(1000);
    expect(emit).toHaveBeenCalledTimes(2);
    fail = true;
    await vi.advanceTimersByTimeAsync(1000);
    expect(emit).toHaveBeenCalledTimes(3);
    expect(emit.mock.calls[2][2].live.stale).toBe(true);
    await vi.advanceTimersByTimeAsync(1000);
    expect(emit).toHaveBeenCalledTimes(3);
    hub.stopAll();
  });
});
