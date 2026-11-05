import type {
  LolFrame,
  LolPlayerState,
  LolTeamState,
  MapResult,
  MatchDetail,
  MatchStatus,
  MatchSummary,
  PlayerDetail,
  TeamDetail,
  TeamRef,
} from '@esp/shared';
import { TtlCache, fetchJson } from '../../cache.js';
import type { GameProvider } from '../types.js';

// League of Legends via the public lolesports.com API.
// - Schedule, events and teams: esports-api.lolesports.com/persisted/gw
// - Live in-game stats:         feed.lolesports.com/livestats/v1
// Both are what lolesports.com itself uses. They are free but unofficial,
// so every parse below is defensive.

const API = 'https://esports-api.lolesports.com/persisted/gw';
const FEED = 'https://feed.lolesports.com/livestats/v1';

// ---- raw response shapes (only the fields we use) ----

interface RawTeam {
  id?: string;
  name: string;
  code: string;
  image?: string;
  result?: { outcome: 'win' | 'loss' | null; gameWins: number } | null;
}

interface RawEvent {
  startTime: string;
  state: 'unstarted' | 'inProgress' | 'completed';
  type: string;
  blockName?: string;
  league: { name: string; slug?: string };
  match?: { id: string; teams: RawTeam[]; strategy?: { type: string; count: number } };
  streams?: { provider: string; parameter: string }[];
}

interface RawEventDetail {
  id: string;
  league: { name: string };
  match: {
    strategy: { count: number };
    teams: RawTeam[];
    games: { number: number; id: string; state: string; teams: { id: string; side: 'blue' | 'red' }[] }[];
  };
}

interface RawParticipantMeta {
  participantId: number;
  esportsPlayerId: string;
  summonerName: string;
  championId: string;
  role: string;
}

interface RawWindow {
  esportsGameId: string;
  gameMetadata: {
    blueTeamMetadata: { esportsTeamId: string; participantMetadata: RawParticipantMeta[] };
    redTeamMetadata: { esportsTeamId: string; participantMetadata: RawParticipantMeta[] };
  };
  frames: {
    rfc460Timestamp: string;
    gameState: 'in_game' | 'paused' | 'finished';
    blueTeam: RawWindowTeam;
    redTeam: RawWindowTeam;
  }[];
}

interface RawWindowTeam {
  totalGold: number;
  inhibitors: number;
  towers: number;
  barons: number;
  totalKills: number;
  dragons: string[];
  participants: { participantId: number; totalGold: number; level: number; kills: number; deaths: number; assists: number; creepScore: number }[];
}

interface RawDetails {
  frames: { participants: { participantId: number; items: number[]; level: number; creepScore: number; totalGoldEarned: number }[] }[];
}

interface RawTeamFull {
  id: string;
  slug: string;
  name: string;
  code: string;
  image: string;
  players: { id: string; summonerName: string; firstName: string; lastName: string; role: string; image?: string }[];
}

interface GameTrack {
  startedAt?: number;
  goldHistory: { t: number; diff: number }[];
  lastMinute: number;
}

export class LolEsportsProvider implements GameProvider {
  readonly game = 'lol' as const;
  readonly source = 'lolesports.com';
  readonly pollIntervalMs = 10_000;

  private cache = new TtlCache();
  private tracks = new Map<string, GameTrack>();
  private lastFrames = new Map<string, LolFrame>();

  constructor(private readonly apiKey: string, private readonly fetcher: typeof fetchJson = fetchJson) {}

  private api<T>(path: string, params: Record<string, string> = {}): Promise<T> {
    const qs = new URLSearchParams({ hl: 'en-US', ...params });
    return this.fetcher<T>(`${API}/${path}?${qs}`, { headers: { 'x-api-key': this.apiKey } });
  }

  async listMatches(): Promise<MatchSummary[]> {
    return this.cache.get('schedule', 60_000, async () => {
      const [schedule, live] = await Promise.all([
        this.api<{ data: { schedule: { events: RawEvent[] } } }>('getSchedule'),
        this.api<{ data: { schedule: { events: RawEvent[] | null } } }>('getLive').catch(() => null),
      ]);
      const events = [...(live?.data.schedule.events ?? []), ...schedule.data.schedule.events];
      const seen = new Set<string>();
      const out: MatchSummary[] = [];
      for (const e of events) {
        if (e.type !== 'match' || !e.match || seen.has(e.match.id)) continue;
        if (e.match.teams.length < 2) continue;
        seen.add(e.match.id);
        out.push(normalizeEvent(e));
      }
      return out;
    });
  }

  async getMatch(id: string): Promise<MatchDetail | null> {
    const raw = await this.cache.get(`event:${id}`, 20_000, () =>
      this.api<{ data: { event: RawEventDetail | null } }>('getEventDetails', { id }),
    );
    const event = raw.data.event;
    if (!event) return null;

    const summary = (await this.listMatches()).find((m) => m.id === id);
    const teams = event.match.teams;
    const games = event.match.games.filter((g) => g.state !== 'unneeded');
    const current = games.find((g) => g.state === 'inProgress') ?? [...games].reverse().find((g) => g.state === 'completed');

    let live: LolFrame | null = null;
    if (current) {
      live = await this.liveFrame(current.id, current.number, teams).catch(() => {
        const last = this.lastFrames.get(current.id);
        return last ? { ...last, stale: true } : null;
      });
    }

    const maps: MapResult[] = games.map((g) => ({
      number: g.number,
      name: `Game ${g.number}`,
      status: g.state === 'completed' ? 'finished' : g.state === 'inProgress' ? 'live' : 'upcoming',
      score: [0, 0],
    }));
    if (live) {
      const m = maps.find((x) => x.number === live!.mapNumber);
      if (m) m.score = [live.teams[0].kills, live.teams[1].kills];
    }

    const status: MatchStatus = summary?.status ?? (games.some((g) => g.state === 'inProgress') ? 'live' : 'upcoming');
    const winner = teams[0].result?.outcome === 'win' ? 0 : teams[1].result?.outcome === 'win' ? 1 : undefined;
    return {
      id,
      game: 'lol',
      league: event.league.name,
      stage: summary?.stage,
      bestOf: event.match.strategy.count,
      status,
      startTime: summary?.startTime ?? new Date().toISOString(),
      teams: [
        { team: teamRef(teams[0]), score: teams[0].result?.gameWins ?? 0 },
        { team: teamRef(teams[1]), score: teams[1].result?.gameWins ?? 0 },
      ],
      winner,
      streamUrl: summary?.streamUrl,
      maps,
      live,
      source: this.source,
      coverage: 'full',
    };
  }

  /** Reads the live window and details feeds for one game and normalizes them. */
  private async liveFrame(gameId: string, number: number, matchTeams: RawTeam[]): Promise<LolFrame | null> {
    const track = this.tracks.get(gameId) ?? { goldHistory: [], lastMinute: -1 };
    this.tracks.set(gameId, track);

    // The feed wants a timestamp on a 10-second boundary, a little in the past.
    const startingTime = new Date(Math.floor((Date.now() - 45_000) / 10_000) * 10_000).toISOString();
    const [window, details] = await Promise.all([
      this.fetcher<RawWindow>(`${FEED}/window/${gameId}?startingTime=${startingTime}`),
      this.fetcher<RawDetails>(`${FEED}/details/${gameId}?startingTime=${startingTime}`).catch(() => null),
    ]);
    if (!track.startedAt) {
      // Without startingTime the feed returns the first frames of the game.
      const first = await this.fetcher<RawWindow>(`${FEED}/window/${gameId}`).catch(() => null);
      const ts = first?.frames?.[0]?.rfc460Timestamp;
      if (ts) track.startedAt = Date.parse(ts);
    }

    const frame = window.frames?.[window.frames.length - 1];
    if (!frame) return this.lastFrames.get(gameId) ?? null;

    // Team 0 in our model is the first team of the match, whatever side it plays.
    const blueId = window.gameMetadata.blueTeamMetadata.esportsTeamId;
    const blueIsTeam0 = !matchTeams[0].id || matchTeams[0].id === blueId;
    const toIndex = (side: 'blue' | 'red'): 0 | 1 => ((side === 'blue') === blueIsTeam0 ? 0 : 1);

    const itemNames = await this.itemNames();
    const detailParts = new Map<number, RawDetails['frames'][number]['participants'][number]>();
    for (const p of details?.frames?.[details.frames.length - 1]?.participants ?? []) detailParts.set(p.participantId, p);

    const players: LolPlayerState[] = [];
    const teams: LolTeamState[] = [];
    for (const side of ['blue', 'red'] as const) {
      const meta = side === 'blue' ? window.gameMetadata.blueTeamMetadata : window.gameMetadata.redTeamMetadata;
      const t = side === 'blue' ? frame.blueTeam : frame.redTeam;
      teams[toIndex(side)] = {
        side,
        gold: t.totalGold,
        kills: t.totalKills,
        towers: t.towers,
        inhibitors: t.inhibitors,
        barons: t.barons,
        dragons: t.dragons ?? [],
      };
      for (const pm of meta.participantMetadata) {
        const ps = t.participants.find((x) => x.participantId === pm.participantId);
        const d = detailParts.get(pm.participantId);
        players.push({
          playerId: pm.esportsPlayerId,
          name: pm.summonerName.replace(/^\S+\s/, ''), // "T1 Faker" -> "Faker"
          teamIndex: toIndex(side),
          role: capitalize(pm.role),
          champion: pm.championId,
          level: ps?.level ?? d?.level ?? 1,
          kills: ps?.kills ?? 0,
          deaths: ps?.deaths ?? 0,
          assists: ps?.assists ?? 0,
          cs: ps?.creepScore ?? d?.creepScore ?? 0,
          gold: ps?.totalGold ?? d?.totalGoldEarned ?? 0,
          items: (d?.items ?? []).map((id) => itemNames.get(String(id)) ?? String(id)),
        });
      }
    }
    players.sort((a, b) => a.teamIndex - b.teamIndex);

    const ts = Date.parse(frame.rfc460Timestamp);
    const gameTime = track.startedAt ? Math.max(0, Math.round((ts - track.startedAt) / 1000)) : 0;
    const minute = Math.floor(gameTime / 60);
    if (minute > track.lastMinute) {
      track.lastMinute = minute;
      track.goldHistory.push({ t: gameTime, diff: teams[0].gold - teams[1].gold });
    }

    const out: LolFrame = {
      kind: 'lol',
      mapNumber: number,
      updatedAt: new Date().toISOString(),
      gameTime,
      state: frame.gameState,
      teams: teams as [LolTeamState, LolTeamState],
      players,
      goldHistory: [...track.goldHistory],
    };
    this.lastFrames.set(gameId, out);
    return out;
  }

  /** Item id -> name from Riot's Data Dragon CDN. Falls back to ids if unavailable. */
  private itemNames(): Promise<Map<string, string>> {
    return this.cache.get('items', 24 * 3600_000, async () => {
      try {
        const versions = await this.fetcher<string[]>('https://ddragon.leagueoflegends.com/api/versions.json');
        const items = await this.fetcher<{ data: Record<string, { name: string }> }>(
          `https://ddragon.leagueoflegends.com/cdn/${versions[0]}/data/en_US/item.json`,
        );
        return new Map(Object.entries(items.data).map(([id, v]) => [id, v.name]));
      } catch {
        return new Map();
      }
    });
  }

  private allTeams(): Promise<RawTeamFull[]> {
    return this.cache.get('teams', 6 * 3600_000, async () => {
      const raw = await this.api<{ data: { teams: RawTeamFull[] } }>('getTeams');
      return raw.data.teams;
    });
  }

  async getTeam(id: string): Promise<TeamDetail | null> {
    const team = (await this.allTeams()).find((t) => t.id === id || t.slug === id);
    if (!team) return null;
    const recent = (await this.listMatches()).filter((m) => m.teams.some((s) => s.team.code === team.code));
    return {
      id: team.id,
      game: 'lol',
      name: team.name,
      code: team.code,
      logo: team.image,
      roster: team.players.map((p) => ({ id: p.id, name: p.summonerName, role: capitalize(p.role) })),
      recent,
      source: this.source,
    };
  }

  async getPlayer(id: string): Promise<PlayerDetail | null> {
    const teams = await this.allTeams();
    for (const team of teams) {
      const p = team.players.find((x) => x.id === id);
      if (!p) continue;
      const matches = (await this.listMatches()).filter((m) => m.teams.some((s) => s.team.code === team.code));
      const live = matches.find((m) => m.status === 'live');
      return {
        id: p.id,
        game: 'lol',
        name: p.summonerName,
        realName: `${p.firstName} ${p.lastName}`.trim() || undefined,
        role: capitalize(p.role),
        team: { id: team.id, name: team.name, code: team.code, logo: team.image },
        recent: matches
          .filter((m) => m.status === 'finished')
          .slice(-15)
          .reverse()
          .map((m) => {
            const ti = m.teams[0].team.code === team.code ? 0 : 1;
            return {
              matchId: m.id,
              opponent: m.teams[1 - ti].team.name,
              date: m.startTime,
              result: m.winner === undefined ? null : m.winner === ti ? 'W' : 'L',
              stats: { Score: `${m.teams[ti].score}-${m.teams[1 - ti].score}` },
            };
          }),
        liveMatchId: live?.id,
        source: this.source,
      };
    }
    return null;
  }
}

export function normalizeEvent(e: RawEvent): MatchSummary {
  const [a, b] = e.match!.teams;
  const status: MatchStatus = e.state === 'completed' ? 'finished' : e.state === 'inProgress' ? 'live' : 'upcoming';
  const twitch = e.streams?.find((s) => s.provider === 'twitch');
  return {
    id: e.match!.id,
    game: 'lol',
    league: e.league.name,
    stage: e.blockName,
    bestOf: e.match!.strategy?.count ?? 1,
    status,
    startTime: e.startTime,
    teams: [
      { team: teamRef(a), score: a.result?.gameWins ?? 0 },
      { team: teamRef(b), score: b.result?.gameWins ?? 0 },
    ],
    winner: a.result?.outcome === 'win' ? 0 : b.result?.outcome === 'win' ? 1 : undefined,
    streamUrl: twitch ? `https://twitch.tv/${twitch.parameter}` : undefined,
  };
}

function teamRef(t: RawTeam): TeamRef {
  return { id: t.id ?? t.code.toLowerCase(), name: t.name, code: t.code, logo: t.image };
}

function capitalize(s: string): string {
  if (!s) return s;
  if (s.toLowerCase() === 'bottom') return 'Bot';
  return s[0].toUpperCase() + s.slice(1).toLowerCase();
}
