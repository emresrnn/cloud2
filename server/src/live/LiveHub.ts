import type { GameId, MatchDetail } from '@esp/shared';
import { roomKey } from '@esp/shared';
import type { ProviderRegistry } from '../providers/registry.js';

export type Emit = (room: string, event: 'match:update', payload: MatchDetail) => void;

interface Watch {
  game: GameId;
  matchId: string;
  viewers: Set<string>;
  timer?: NodeJS.Timeout;
  last?: MatchDetail;
  lastJson?: string;
  inFlight: boolean;
}

/**
 * Runs one poller per watched match, shared by every viewer of that match.
 * Starts when the first viewer joins, stops when the last one leaves, and
 * only emits when the data actually changed.
 */
export class LiveHub {
  private watches = new Map<string, Watch>();

  constructor(private readonly providers: ProviderRegistry, private readonly emit: Emit) {}

  /** Adds a viewer. Resolves with the current state so the client can render at once. */
  async join(viewerId: string, game: GameId, matchId: string): Promise<MatchDetail | null> {
    const key = roomKey(game, matchId);
    let w = this.watches.get(key);
    if (!w) {
      w = { game, matchId, viewers: new Set(), inFlight: false };
      this.watches.set(key, w);
    }
    w.viewers.add(viewerId);
    if (!w.timer) {
      const provider = this.providers.get(game);
      if (provider) {
        w.timer = setInterval(() => void this.poll(key), provider.pollIntervalMs);
      }
    }
    if (w.last) return w.last;
    await this.poll(key);
    return w.last ?? null;
  }

  leave(viewerId: string, game: GameId, matchId: string) {
    const key = roomKey(game, matchId);
    const w = this.watches.get(key);
    if (!w) return;
    w.viewers.delete(viewerId);
    if (w.viewers.size === 0) {
      clearInterval(w.timer);
      this.watches.delete(key);
    }
  }

  leaveAll(viewerId: string) {
    for (const w of [...this.watches.values()]) {
      if (w.viewers.has(viewerId)) this.leave(viewerId, w.game, w.matchId);
    }
  }

  stats() {
    return [...this.watches.entries()].map(([key, w]) => ({ key, viewers: w.viewers.size }));
  }

  stopAll() {
    for (const w of this.watches.values()) clearInterval(w.timer);
    this.watches.clear();
  }

  private async poll(key: string) {
    const w = this.watches.get(key);
    if (!w || w.inFlight) return;
    const provider = this.providers.get(w.game);
    if (!provider) return;
    w.inFlight = true;
    try {
      const detail = await provider.getMatch(w.matchId);
      if (!detail) return;
      const json = JSON.stringify({ ...detail, live: detail.live && { ...detail.live, updatedAt: undefined } });
      w.last = detail;
      if (json !== w.lastJson) {
        w.lastJson = json;
        this.emit(key, 'match:update', detail);
      }
    } catch {
      // Keep showing the last good state, marked as stale.
      if (w.last?.live && !w.last.live.stale) {
        w.last = { ...w.last, live: { ...w.last.live, stale: true } };
        w.lastJson = undefined;
        this.emit(key, 'match:update', w.last);
      }
    } finally {
      w.inFlight = false;
    }
  }
}
