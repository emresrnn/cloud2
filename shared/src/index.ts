// Shared types used by both the server and the web client.
// Every provider normalizes its data into these shapes.

export type GameId = 'lol' | 'cs2' | 'valorant';

export const GAMES: { id: GameId; name: string; short: string }[] = [
  { id: 'lol', name: 'League of Legends', short: 'LoL' },
  { id: 'cs2', name: 'Counter-Strike 2', short: 'CS2' },
  { id: 'valorant', name: 'Valorant', short: 'VAL' },
];

export type MatchStatus = 'upcoming' | 'live' | 'finished';

export interface TeamRef {
  id: string;
  name: string;
  code: string;
  logo?: string;
}

export interface TeamSide {
  team: TeamRef;
  /** Maps or games won in the series. */
  score: number;
}

export interface MatchSummary {
  /** Provider-local id. Together with `game` it identifies the match. */
  id: string;
  game: GameId;
  league: string;
  stage?: string;
  bestOf: number;
  status: MatchStatus;
  startTime: string;
  teams: [TeamSide, TeamSide];
  winner?: 0 | 1;
  streamUrl?: string;
}

export interface MapResult {
  number: number;
  /** Map name for shooters, "Game N" for LoL. */
  name: string;
  status: MatchStatus;
  score: [number, number];
  winner?: 0 | 1;
}

export interface MatchDetail extends MatchSummary {
  maps: MapResult[];
  live: LiveFrame | null;
  /** Name of the data source, shown in the UI. */
  source: string;
  /** What the source can provide, so the UI can explain missing parts. */
  coverage: 'full' | 'scores' | 'schedule';
}

// ---------- live frames ----------

interface FrameBase {
  mapNumber: number;
  updatedAt: string;
  /** True when the last poll failed and this is the last good frame. */
  stale?: boolean;
}

export interface LolTeamState {
  side: 'blue' | 'red';
  gold: number;
  kills: number;
  towers: number;
  inhibitors: number;
  barons: number;
  dragons: string[];
}

export interface LolPlayerState {
  playerId: string;
  name: string;
  teamIndex: 0 | 1;
  role: string;
  champion: string;
  level: number;
  kills: number;
  deaths: number;
  assists: number;
  cs: number;
  gold: number;
  items: string[];
}

export interface LolFrame extends FrameBase {
  kind: 'lol';
  gameTime: number;
  state: 'in_game' | 'paused' | 'finished';
  teams: [LolTeamState, LolTeamState];
  players: LolPlayerState[];
  /** Gold difference over time, team 0 minus team 1. */
  goldHistory: { t: number; diff: number }[];
}

export interface RoundResult {
  number: number;
  winner: 0 | 1;
  reason?: 'elimination' | 'bomb' | 'defuse' | 'time';
}

export interface ShooterPlayerState {
  playerId: string;
  name: string;
  teamIndex: 0 | 1;
  agent?: string;
  kills: number;
  deaths: number;
  assists: number;
  /** Average damage per round (CS2). */
  adr?: number;
  /** Average combat score (Valorant). */
  acs?: number;
  hsPercent?: number;
  alive?: boolean;
  money?: number;
}

export interface ShooterFrame extends FrameBase {
  kind: 'shooter';
  mapName: string;
  round: number;
  teams: [{ score: number; side: string }, { score: number; side: string }];
  rounds: RoundResult[];
  players: ShooterPlayerState[];
}

export type LiveFrame = LolFrame | ShooterFrame;

// ---------- players and teams ----------

export interface PlayerMatchLine {
  matchId: string;
  opponent: string;
  date: string;
  result: 'W' | 'L' | null;
  stats: Record<string, string | number>;
}

export interface PlayerDetail {
  id: string;
  game: GameId;
  name: string;
  realName?: string;
  role?: string;
  country?: string;
  team?: TeamRef;
  recent: PlayerMatchLine[];
  /** Set when the player is in a live match right now. */
  liveMatchId?: string;
  source: string;
}

export interface TeamDetail {
  id: string;
  game: GameId;
  name: string;
  code: string;
  logo?: string;
  roster: { id: string; name: string; role?: string }[];
  recent: MatchSummary[];
  source: string;
}

// ---------- users and chat ----------

export interface PublicUser {
  id: number;
  username: string;
  role: 'user' | 'mod';
}

export interface ChatMessage {
  id: number;
  room: string;
  userId: number;
  username: string;
  body: string;
  createdAt: string;
}

export const CHAT_MAX_LENGTH = 300;

export function roomKey(game: GameId, matchId: string): string {
  return `${game}/${matchId}`;
}

export function isGameId(value: string): value is GameId {
  return value === 'lol' || value === 'cs2' || value === 'valorant';
}
