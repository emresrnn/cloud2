import type {
  MapResult,
  MatchDetail,
  MatchStatus,
  MatchSummary,
  PlayerDetail,
  ShooterFrame,
  TeamDetail,
} from '@esp/shared';
import { TtlCache, fetchJson } from '../../cache.js';
import type { GameProvider } from '../types.js';

// GRID Open Access (https://grid.gg/open-access/). Free key after signup.
// - Central Data API: schedule, teams, players
// - Series State API: live and final state per series (maps, rounds, player K/D/A)
// Coverage depends on which tournaments GRID has rights to.

const CENTRAL = 'https://api-op.grid.gg/central-data/graphql';
const STATE = 'https://api-op.grid.gg/live-data-feed/series-state/graphql';

const TITLE_IDS = { cs2: '28', valorant: '6' } as const;

interface RawSeriesNode {
  id: string;
  startTimeScheduled: string;
  format?: { nameShortened?: string } | null;
  tournament?: { name?: string; nameShortened?: string } | null;
  teams: { baseInfo: { id: string; name: string; nameShortened?: string | null; logoUrl?: string | null } }[];
}

interface RawStatePlayer {
  id: string;
  name: string;
  kills: number;
  deaths: number;
  killAssistsGiven?: number;
}

interface RawState {
  id: string;
  started: boolean;
  finished: boolean;
  updatedAt?: string;
  teams: { id: string; name: string; score: number; won: boolean }[];
  games: {
    sequenceNumber: number;
    started: boolean;
    finished: boolean;
    map?: { name: string } | null;
    teams: { id: string; name: string; side?: string | null; score: number; won: boolean; players: RawStatePlayer[] }[];
    segments?: { sequenceNumber: number; teams: { id: string; won: boolean }[] }[];
  }[];
}

const SERIES_QUERY = `query Series($filter: SeriesFilter, $first: Int) {
  allSeries(filter: $filter, first: $first, orderBy: StartTimeScheduled) {
    edges { node {
      id startTimeScheduled
      format { nameShortened }
      tournament { name nameShortened }
      teams { baseInfo { id name nameShortened logoUrl } }
    } }
  }
}`;

const STATE_QUERY = `query State($id: ID!) {
  seriesState(id: $id) {
    id started finished updatedAt
    teams { id name score won }
    games {
      sequenceNumber started finished
      map { name }
      teams { id name side score won players { id name kills deaths killAssistsGiven } }
      segments { sequenceNumber teams { id won } }
    }
  }
}`;

export class GridProvider implements GameProvider {
  readonly source = 'GRID';
  readonly pollIntervalMs = 5_000;
  private cache = new TtlCache();

  constructor(
    readonly game: 'cs2' | 'valorant',
    private readonly apiKey: string,
    private readonly fetcher: typeof fetchJson = fetchJson,
  ) {}

  private async gql<T>(url: string, query: string, variables: Record<string, unknown>): Promise<T> {
    const res = await this.fetcher<{ data?: T; errors?: { message: string }[] }>(url, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-api-key': this.apiKey },
      body: JSON.stringify({ query, variables }),
    });
    if (!res.data) throw new Error(res.errors?.[0]?.message ?? 'GRID returned no data');
    return res.data;
  }

  private series(): Promise<RawSeriesNode[]> {
    return this.cache.get('series', 120_000, async () => {
      const now = Date.now();
      const data = await this.gql<{ allSeries: { edges: { node: RawSeriesNode }[] } }>(CENTRAL, SERIES_QUERY, {
        first: 50,
        filter: {
          titleId: TITLE_IDS[this.game],
          startTimeScheduled: {
            gte: new Date(now - 24 * 3600_000).toISOString(),
            lte: new Date(now + 48 * 3600_000).toISOString(),
          },
        },
      });
      return data.allSeries.edges.map((e) => e.node).filter((n) => n.teams.length === 2);
    });
  }

  private state(id: string, ttl = 4_000): Promise<RawState | null> {
    return this.cache.get(`state:${id}`, ttl, async () => {
      const data = await this.gql<{ seriesState: RawState | null }>(STATE, STATE_QUERY, { id });
      return data.seriesState;
    });
  }

  async listMatches(): Promise<MatchSummary[]> {
    const nodes = await this.series();
    const now = Date.now();
    // Only series that should have started recently need a state lookup.
    return Promise.all(
      nodes.map(async (n) => {
        const start = Date.parse(n.startTimeScheduled);
        const st = start < now && start > now - 12 * 3600_000 ? await this.state(n.id, 60_000).catch(() => null) : null;
        return this.summary(n, st);
      }),
    );
  }

  async getMatch(id: string): Promise<MatchDetail | null> {
    const node = (await this.series()).find((n) => n.id === id);
    const st = await this.state(id).catch(() => null);
    if (!node && !st) return null;
    const base = node
      ? this.summary(node, st)
      : this.summary({ id, startTimeScheduled: new Date().toISOString(), teams: st!.teams.map((t) => ({ baseInfo: { id: t.id, name: t.name } })) }, st);
    const teamIds = base.teams.map((t) => t.team.id);
    const games = [...(st?.games ?? [])].sort((a, b) => a.sequenceNumber - b.sequenceNumber);

    const maps: MapResult[] = games.map((g) => {
      const score = teamIds.map((tid) => g.teams.find((t) => t.id === tid)?.score ?? 0) as [number, number];
      const wi = g.teams.findIndex((t) => t.won);
      const winnerId = wi >= 0 ? g.teams[wi].id : undefined;
      return {
        number: g.sequenceNumber,
        name: g.map?.name ?? `Map ${g.sequenceNumber}`,
        status: g.finished ? 'finished' : g.started ? 'live' : 'upcoming',
        score,
        winner: winnerId === undefined ? undefined : (teamIds.indexOf(winnerId) as 0 | 1),
      };
    });

    const current = [...games].reverse().find((g) => g.started);
    let live: ShooterFrame | null = null;
    if (current) {
      const rounds = (current.segments ?? [])
        .filter((s) => s.teams.some((t) => t.won))
        .sort((a, b) => a.sequenceNumber - b.sequenceNumber)
        .map((s) => {
          const wid = s.teams.find((t) => t.won)!.id;
          return { number: s.sequenceNumber, winner: (teamIds.indexOf(wid) === 1 ? 1 : 0) as 0 | 1 };
        });
      const sideTeams = teamIds.map((tid) => current.teams.find((t) => t.id === tid));
      live = {
        kind: 'shooter',
        mapNumber: current.sequenceNumber,
        updatedAt: st?.updatedAt ?? new Date().toISOString(),
        mapName: current.map?.name ?? `Map ${current.sequenceNumber}`,
        round: rounds.length + (current.finished ? 0 : 1),
        teams: [
          { score: sideTeams[0]?.score ?? 0, side: sideTeams[0]?.side?.toUpperCase() ?? '' },
          { score: sideTeams[1]?.score ?? 0, side: sideTeams[1]?.side?.toUpperCase() ?? '' },
        ],
        rounds,
        players: sideTeams.flatMap((t, ti) =>
          (t?.players ?? []).map((p) => ({
            playerId: p.id,
            name: p.name,
            teamIndex: ti as 0 | 1,
            kills: p.kills,
            deaths: p.deaths,
            assists: p.killAssistsGiven ?? 0,
          })),
        ),
      };
    }
    return { ...base, maps, live, source: this.source, coverage: 'full' };
  }

  async getTeam(id: string): Promise<TeamDetail | null> {
    const nodes = await this.series();
    const team = nodes.flatMap((n) => n.teams).find((t) => t.baseInfo.id === id)?.baseInfo;
    if (!team) return null;
    const recent = (await this.listMatches()).filter((m) => m.teams.some((s) => s.team.id === id));
    return {
      id,
      game: this.game,
      name: team.name,
      code: team.nameShortened ?? team.name,
      logo: team.logoUrl ?? undefined,
      roster: [],
      recent,
      source: this.source,
    };
  }

  async getPlayer(id: string): Promise<PlayerDetail | null> {
    // GRID has no cheap player search in Open Access; we look the player up in
    // the states we already hold for recent series.
    const matches = await this.listMatches();
    const lines: PlayerDetail['recent'] = [];
    let found: { name: string; team?: { id: string; name: string } } | null = null;
    let liveMatchId: string | undefined;
    for (const m of matches.filter((x) => x.status !== 'upcoming')) {
      const st = await this.state(m.id, 60_000).catch(() => null);
      for (const g of st?.games ?? []) {
        for (const t of g.teams) {
          const p = t.players.find((x) => x.id === id);
          if (!p) continue;
          found = { name: p.name, team: { id: t.id, name: t.name } };
          if (m.status === 'live') liveMatchId = m.id;
          const ti = m.teams[0].team.id === t.id ? 0 : 1;
          lines.push({
            matchId: m.id,
            opponent: m.teams[1 - ti].team.name,
            date: m.startTime,
            result: g.finished ? (t.won ? 'W' : 'L') : null,
            stats: { Map: g.map?.name ?? `Map ${g.sequenceNumber}`, K: p.kills, D: p.deaths, A: p.killAssistsGiven ?? 0 },
          });
        }
      }
    }
    if (!found) return null;
    const teamRef = found.team ? matches.flatMap((m) => m.teams).find((s) => s.team.id === found!.team!.id)?.team : undefined;
    return { id, game: this.game, name: found.name, team: teamRef, recent: lines, liveMatchId, source: this.source };
  }

  private summary(n: RawSeriesNode, st: RawState | null): MatchSummary {
    const teams = n.teams.map((t) => t.baseInfo);
    const score = (tid: string) => st?.teams.find((t) => t.id === tid)?.score ?? 0;
    const status: MatchStatus = st?.finished ? 'finished' : st?.started ? 'live' : 'upcoming';
    const bo = Number(n.format?.nameShortened?.replace(/\D/g, '')) || 1;
    const wi = st?.finished ? st.teams.findIndex((t) => t.won) : -1;
    const winnerId = wi >= 0 ? st!.teams[wi].id : undefined;
    return {
      id: n.id,
      game: this.game,
      league: n.tournament?.nameShortened ?? n.tournament?.name ?? 'Unknown',
      stage: n.tournament?.name,
      bestOf: bo,
      status,
      startTime: n.startTimeScheduled,
      teams: [0, 1].map((i) => ({
        team: { id: teams[i].id, name: teams[i].name, code: teams[i].nameShortened ?? teams[i].name, logo: teams[i].logoUrl ?? undefined },
        score: score(teams[i].id),
      })) as MatchSummary['teams'],
      winner: winnerId === undefined ? undefined : winnerId === teams[0].id ? 0 : 1,
    };
  }
}
