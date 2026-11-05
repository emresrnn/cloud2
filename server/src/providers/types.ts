import type { GameId, MatchDetail, MatchSummary, PlayerDetail, TeamDetail } from '@esp/shared';

/**
 * One data source for one game. Adding a new game or source means writing
 * one of these and registering it in `providers/registry.ts`.
 */
export interface GameProvider {
  readonly game: GameId;
  /** Human-readable source name shown in the UI. */
  readonly source: string;
  /** How often LiveHub polls `getMatch` while someone is watching. */
  readonly pollIntervalMs: number;

  listMatches(): Promise<MatchSummary[]>;
  /** Full detail including the current live frame, or null if unknown. */
  getMatch(id: string): Promise<MatchDetail | null>;
  getPlayer(id: string): Promise<PlayerDetail | null>;
  getTeam(id: string): Promise<TeamDetail | null>;
}
