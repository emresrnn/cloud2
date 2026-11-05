import type {
  GameId,
  MapResult,
  MatchDetail,
  MatchStatus,
  MatchSummary,
  PlayerDetail,
  PlayerMatchLine,
  TeamDetail,
  TeamRef,
} from '@esp/shared';
import type { GameProvider } from '../types.js';
import { CS2_MAPS, LOL_ROLES, MOCK_LEAGUES, MOCK_TEAMS, VALORANT_MAPS } from './data.js';
import { Rng } from './rng.js';
import { LolGameSim, ShooterMapSim, type MapSim, type SimRosterPlayer } from './sim.js';

interface MockTeam extends TeamRef {
  players: { id: string; name: string; role?: string }[];
}

interface SimMatch {
  id: string;
  league: string;
  stage: string;
  bestOf: number;
  startTime: number;
  teams: [MockTeam, MockTeam];
  status: MatchStatus;
  series: [number, number];
  mapPool: string[];
  maps: { name: string; sim: MapSim }[];
  edge: number;
  nextStepAt: number;
}

export interface MockOptions {
  seed?: number;
  now?: () => number;
  /** Real milliseconds per simulation step. */
  stepMs?: number;
}

const MINUTE = 60_000;

/**
 * Simulated live esports for one game. Runs entirely in memory and advances
 * lazily with the clock, so the site has realistic live data without any keys.
 */
export class MockProvider implements GameProvider {
  readonly source = 'Simulator';
  readonly pollIntervalMs: number;

  private readonly rng: Rng;
  private readonly now: () => number;
  private readonly stepMs: number;
  private readonly teams: MockTeam[];
  private matches: SimMatch[] = [];
  private counter = 0;
  private history = new Map<string, PlayerMatchLine[]>();

  constructor(readonly game: GameId, opts: MockOptions = {}) {
    this.rng = new Rng(opts.seed ?? hash(game) ^ Date.now());
    this.now = opts.now ?? Date.now;
    this.stepMs = opts.stepMs ?? (game === 'lol' ? 2000 : 5000);
    this.pollIntervalMs = Math.min(this.stepMs, 3000);
    this.teams = MOCK_TEAMS[game].map((t) => {
      const id = t.code.toLowerCase();
      return {
        id,
        name: t.name,
        code: t.code,
        players: t.players.map((name, i) => ({
          id: `${id}-${name.toLowerCase()}`,
          name,
          role: game === 'lol' ? LOL_ROLES[i] : undefined,
        })),
      };
    });
    this.seed();
  }

  // ---------- GameProvider ----------

  async listMatches(): Promise<MatchSummary[]> {
    this.advance();
    return this.matches.map((m) => this.summary(m));
  }

  async getMatch(id: string): Promise<MatchDetail | null> {
    this.advance();
    const m = this.matches.find((x) => x.id === id);
    return m ? this.detail(m) : null;
  }

  async getPlayer(id: string): Promise<PlayerDetail | null> {
    this.advance();
    for (const team of this.teams) {
      const p = team.players.find((x) => x.id === id);
      if (!p) continue;
      const live = this.matches.find((m) => m.status === 'live' && m.teams.some((t) => t.id === team.id));
      return {
        id: p.id,
        game: this.game,
        name: p.name,
        role: p.role,
        team: ref(team),
        recent: [...(this.history.get(p.id) ?? [])].reverse().slice(0, 15),
        liveMatchId: live?.id,
        source: this.source,
      };
    }
    return null;
  }

  async getTeam(id: string): Promise<TeamDetail | null> {
    this.advance();
    const team = this.teams.find((t) => t.id === id);
    if (!team) return null;
    return {
      id: team.id,
      game: this.game,
      name: team.name,
      code: team.code,
      roster: team.players,
      recent: this.matches
        .filter((m) => m.teams.some((t) => t.id === id))
        .map((m) => this.summary(m))
        .sort((a, b) => b.startTime.localeCompare(a.startTime)),
      source: this.source,
    };
  }

  // ---------- simulation ----------

  private seed() {
    const now = this.now();
    // Two live matches, already in progress.
    this.createMatch(now - 3 * MINUTE);
    this.createMatch(now - 1 * MINUTE);
    // Finished results from earlier today.
    for (const hoursAgo of [2, 4, 6, 9]) {
      const m = this.createMatch(now - hoursAgo * 60 * MINUTE);
      this.runToEnd(m);
    }
    // Upcoming.
    for (const minutes of [4, 15, 45, 120]) this.createMatch(now + minutes * MINUTE);
    this.advance();
  }

  private createMatch(startTime: number): SimMatch {
    const [a, b] = this.rng.shuffle(this.teams).slice(0, 2);
    const pool = this.game === 'lol' ? [] : this.rng.shuffle(this.game === 'cs2' ? CS2_MAPS : VALORANT_MAPS);
    const bestOf = this.game === 'lol' ? this.rng.pick([1, 3, 3, 5]) : this.rng.pick([1, 3, 3]);
    const m: SimMatch = {
      id: `m${++this.counter}`,
      league: this.rng.pick(MOCK_LEAGUES[this.game]),
      stage: this.rng.pick(['Group A', 'Group B', 'Quarterfinal', 'Semifinal', 'Week 3']),
      bestOf,
      startTime,
      teams: [a, b],
      status: 'upcoming',
      series: [0, 0],
      mapPool: pool,
      maps: [],
      edge: (this.rng.next() - 0.5) * 0.2,
      nextStepAt: startTime,
    };
    this.matches.push(m);
    return m;
  }

  private startMap(m: SimMatch) {
    const roster: SimRosterPlayer[] = m.teams.flatMap((t, ti) =>
      t.players.map((p) => ({ id: p.id, name: p.name, teamIndex: ti as 0 | 1 })),
    );
    const n = m.maps.length;
    if (this.game === 'lol') {
      m.maps.push({ name: `Game ${n + 1}`, sim: new LolGameSim(this.rng, roster, m.edge) });
    } else {
      const name = m.mapPool[n % m.mapPool.length];
      m.maps.push({ name, sim: new ShooterMapSim(this.rng, roster, name, this.game, m.edge) });
    }
  }

  /** Advances one step. Returns false when the match is over. */
  private stepMatch(m: SimMatch): boolean {
    if (m.status === 'upcoming') {
      m.status = 'live';
      this.startMap(m);
      return true;
    }
    if (m.status !== 'live') return false;
    const current = m.maps[m.maps.length - 1];
    current.sim.step(this.rng);
    if (!current.sim.finished) return true;

    m.series[current.sim.winner!] += 1;
    const needed = Math.ceil(m.bestOf / 2);
    if (m.series[0] >= needed || m.series[1] >= needed) {
      m.status = 'finished';
      this.recordHistory(m);
      return false;
    }
    this.startMap(m);
    return true;
  }

  private runToEnd(m: SimMatch) {
    for (let i = 0; i < 5000 && this.stepMatch(m); i++);
  }

  private advance() {
    const now = this.now();
    for (const m of this.matches) {
      if (m.status === 'finished') continue;
      let guard = 0;
      while (m.nextStepAt <= now && guard++ < 2000) {
        m.nextStepAt += this.stepMs;
        if (!this.stepMatch(m)) break;
      }
    }

    // Keep the schedule full: four upcoming matches and at most 12 results.
    const upcoming = this.matches.filter((m) => m.status === 'upcoming');
    let last = Math.max(now, ...upcoming.map((m) => m.startTime));
    for (let i = upcoming.length; i < 4; i++) {
      last += this.rng.int(6, 25) * MINUTE;
      this.createMatch(last);
    }
    const finished = this.matches.filter((m) => m.status === 'finished').sort((a, b) => b.startTime - a.startTime);
    const drop = new Set(finished.slice(12).map((m) => m.id));
    if (drop.size) this.matches = this.matches.filter((m) => !drop.has(m.id));
  }

  private recordHistory(m: SimMatch) {
    const totals = new Map<string, Record<string, number | string>>();
    for (const map of m.maps) {
      for (const [pid, line] of map.sim.playerStats()) {
        const acc = totals.get(pid) ?? {};
        for (const [k, v] of Object.entries(line)) {
          if (typeof v === 'number') acc[k] = ((acc[k] as number) ?? 0) + v;
          else acc[k] = acc[k] ? `${acc[k]}, ${v}` : v;
        }
        totals.set(pid, acc);
      }
    }
    const winner = m.series[0] > m.series[1] ? 0 : 1;
    for (const [ti, team] of m.teams.entries()) {
      for (const p of team.players) {
        const stats = totals.get(p.id) ?? {};
        // Per-round averages make no sense summed across maps.
        for (const key of ['ADR', 'ACS']) {
          if (typeof stats[key] === 'number') stats[key] = Math.round((stats[key] as number) / m.maps.length);
        }
        const list = this.history.get(p.id) ?? [];
        list.push({
          matchId: m.id,
          opponent: m.teams[1 - ti].name,
          date: new Date(m.startTime).toISOString(),
          result: winner === ti ? 'W' : 'L',
          stats,
        });
        this.history.set(p.id, list.slice(-30));
      }
    }
  }

  // ---------- normalization ----------

  private summary(m: SimMatch): MatchSummary {
    return {
      id: m.id,
      game: this.game,
      league: m.league,
      stage: m.stage,
      bestOf: m.bestOf,
      status: m.status,
      startTime: new Date(m.startTime).toISOString(),
      teams: [
        { team: ref(m.teams[0]), score: m.series[0] },
        { team: ref(m.teams[1]), score: m.series[1] },
      ],
      winner: m.status === 'finished' ? (m.series[0] > m.series[1] ? 0 : 1) : undefined,
    };
  }

  private detail(m: SimMatch): MatchDetail {
    const now = this.now();
    const maps: MapResult[] = m.maps.map((map, i) => ({
      number: i + 1,
      name: map.name,
      status: map.sim.finished ? 'finished' : 'live',
      score: [...map.sim.score] as [number, number],
      winner: map.sim.winner,
    }));
    // Shooters show the planned veto for maps not yet played.
    if (this.game !== 'lol' && m.status !== 'finished') {
      for (let i = maps.length; i < m.bestOf; i++) {
        maps.push({ number: i + 1, name: m.mapPool[i % m.mapPool.length], status: 'upcoming', score: [0, 0] });
      }
    }
    const current = m.maps[m.maps.length - 1];
    return {
      ...this.summary(m),
      maps,
      live: current ? current.sim.frame(m.maps.length, now) : null,
      source: this.source,
      coverage: 'full',
    };
  }
}

function ref(t: MockTeam): TeamRef {
  return { id: t.id, name: t.name, code: t.code };
}

function hash(s: string): number {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return h >>> 0;
}
