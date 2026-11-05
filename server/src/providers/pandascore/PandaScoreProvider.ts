import type {
  MapResult,
  MatchDetail,
  MatchStatus,
  MatchSummary,
  PlayerDetail,
  TeamDetail,
} from '@esp/shared';
import { TtlCache, fetchJson } from '../../cache.js';
import type { GameProvider } from '../types.js';

// PandaScore REST API, free "fixtures" tier: schedule, results, per-map
// scores, teams and rosters. Round-by-round and per-player live stats are on
// paid plans, so this provider reports coverage 'scores'.
// Docs: https://developers.pandascore.co/docs

const BASE = 'https://api.pandascore.co';

interface RawOpponent {
  opponent: { id: number; name: string; acronym: string | null; image_url: string | null };
}

interface RawMatch {
  id: number;
  status: 'not_started' | 'running' | 'finished' | 'canceled' | 'postponed';
  begin_at: string | null;
  scheduled_at: string | null;
  number_of_games: number;
  league: { name: string };
  serie?: { full_name?: string };
  tournament?: { name?: string };
  opponents: RawOpponent[];
  results: { team_id: number; score: number }[];
  winner_id: number | null;
  games: { position: number; status: string; winner: { id: number | null } | null; map?: { name: string } | null }[];
  streams_list?: { main: boolean; raw_url: string }[];
}

interface RawTeam {
  id: number;
  name: string;
  acronym: string | null;
  image_url: string | null;
  players: { id: number; name: string; first_name: string | null; last_name: string | null; role: string | null; nationality: string | null }[];
}

interface RawPlayer {
  id: number;
  name: string;
  first_name: string | null;
  last_name: string | null;
  nationality: string | null;
  role: string | null;
  current_team: { id: number; name: string; acronym: string | null; image_url: string | null } | null;
}

export class PandaScoreProvider implements GameProvider {
  readonly source = 'PandaScore';
  readonly pollIntervalMs = 30_000;
  private cache = new TtlCache();
  private readonly slug: string;

  constructor(
    readonly game: 'cs2' | 'valorant',
    private readonly token: string,
    private readonly fetcher: typeof fetchJson = fetchJson,
  ) {
    this.slug = game === 'cs2' ? 'csgo' : 'valorant';
  }

  private get<T>(path: string, params: Record<string, string> = {}): Promise<T> {
    const qs = new URLSearchParams(params);
    return this.fetcher<T>(`${BASE}${path}?${qs}`, { headers: { Authorization: `Bearer ${this.token}` } });
  }

  async listMatches(): Promise<MatchSummary[]> {
    return this.cache.get('list', 60_000, async () => {
      const [running, upcoming, past] = await Promise.all([
        this.get<RawMatch[]>(`/${this.slug}/matches/running`, { per_page: '50' }),
        this.get<RawMatch[]>(`/${this.slug}/matches/upcoming`, { per_page: '30', sort: 'begin_at' }),
        this.get<RawMatch[]>(`/${this.slug}/matches/past`, { per_page: '30', sort: '-begin_at' }),
      ]);
      return [...running, ...upcoming, ...past].filter((m) => m.opponents.length === 2).map((m) => this.summary(m));
    });
  }

  async getMatch(id: string): Promise<MatchDetail | null> {
    const m = await this.cache.get(`match:${id}`, 15_000, () => this.get<RawMatch>(`/matches/${encodeURIComponent(id)}`)).catch(() => null);
    if (!m || m.opponents.length < 2) return null;
    const [a, b] = m.opponents.map((o) => o.opponent.id);
    const maps: MapResult[] = [...m.games]
      .sort((x, y) => x.position - y.position)
      .map((g) => {
        const winner = g.winner?.id === a ? 0 : g.winner?.id === b ? 1 : undefined;
        return {
          number: g.position,
          name: g.map?.name ?? `Map ${g.position}`,
          status: g.status === 'finished' ? 'finished' : g.status === 'running' ? 'live' : 'upcoming',
          score: [0, 0],
          winner,
        };
      });
    return { ...this.summary(m), maps, live: null, source: this.source, coverage: 'scores' };
  }

  async getTeam(id: string): Promise<TeamDetail | null> {
    const t = await this.cache.get(`team:${id}`, 3600_000, () => this.get<RawTeam>(`/teams/${encodeURIComponent(id)}`)).catch(() => null);
    if (!t) return null;
    const recent = await this.cache.get(`team-matches:${id}`, 300_000, () =>
      this.get<RawMatch[]>(`/${this.slug}/matches`, { 'filter[opponent_id]': String(t.id), sort: '-begin_at', per_page: '15' }),
    );
    return {
      id: String(t.id),
      game: this.game,
      name: t.name,
      code: t.acronym ?? t.name.slice(0, 3).toUpperCase(),
      logo: t.image_url ?? undefined,
      roster: t.players.map((p) => ({ id: String(p.id), name: p.name, role: p.role ?? undefined })),
      recent: recent.filter((m) => m.opponents.length === 2).map((m) => this.summary(m)),
      source: this.source,
    };
  }

  async getPlayer(id: string): Promise<PlayerDetail | null> {
    const p = await this.cache.get(`player:${id}`, 3600_000, () => this.get<RawPlayer>(`/players/${encodeURIComponent(id)}`)).catch(() => null);
    if (!p) return null;
    const team = p.current_team;
    const matches = team
      ? await this.cache.get(`team-matches:${team.id}`, 300_000, () =>
          this.get<RawMatch[]>(`/${this.slug}/matches`, { 'filter[opponent_id]': String(team.id), sort: '-begin_at', per_page: '15' }),
        )
      : [];
    const summaries = matches.filter((m) => m.opponents.length === 2).map((m) => this.summary(m));
    return {
      id: String(p.id),
      game: this.game,
      name: p.name,
      realName: [p.first_name, p.last_name].filter(Boolean).join(' ') || undefined,
      role: p.role ?? undefined,
      country: p.nationality ?? undefined,
      team: team ? { id: String(team.id), name: team.name, code: team.acronym ?? team.name, logo: team.image_url ?? undefined } : undefined,
      recent: summaries
        .filter((m) => m.status === 'finished')
        .map((m) => {
          const ti = m.teams[0].team.id === String(team!.id) ? 0 : 1;
          return {
            matchId: m.id,
            opponent: m.teams[1 - ti].team.name,
            date: m.startTime,
            result: m.winner === undefined ? null : m.winner === ti ? 'W' : 'L',
            stats: { Maps: `${m.teams[ti].score}-${m.teams[1 - ti].score}` },
          };
        }),
      liveMatchId: summaries.find((m) => m.status === 'live')?.id,
      source: this.source,
    };
  }

  summary(m: RawMatch): MatchSummary {
    const [a, b] = m.opponents.map((o) => o.opponent);
    const score = (teamId: number) => m.results.find((r) => r.team_id === teamId)?.score ?? 0;
    const status: MatchStatus = m.status === 'running' ? 'live' : m.status === 'finished' ? 'finished' : 'upcoming';
    const stream = m.streams_list?.find((s) => s.main) ?? m.streams_list?.[0];
    return {
      id: String(m.id),
      game: this.game,
      league: m.league.name,
      stage: m.serie?.full_name ?? m.tournament?.name,
      bestOf: m.number_of_games,
      status,
      startTime: m.begin_at ?? m.scheduled_at ?? new Date().toISOString(),
      teams: [
        { team: { id: String(a.id), name: a.name, code: a.acronym ?? a.name, logo: a.image_url ?? undefined }, score: score(a.id) },
        { team: { id: String(b.id), name: b.name, code: b.acronym ?? b.name, logo: b.image_url ?? undefined }, score: score(b.id) },
      ],
      winner: m.winner_id === a.id ? 0 : m.winner_id === b.id ? 1 : undefined,
      streamUrl: stream?.raw_url,
    };
  }
}
