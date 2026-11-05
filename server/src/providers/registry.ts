import type { GameId } from '@esp/shared';
import { GridProvider } from './grid/GridProvider.js';
import { LolEsportsProvider } from './lol/LolEsportsProvider.js';
import { MockProvider } from './mock/MockProvider.js';
import { PandaScoreProvider } from './pandascore/PandaScoreProvider.js';
import type { GameProvider } from './types.js';

export type ProviderRegistry = Map<GameId, GameProvider>;

/**
 * Picks the best configured source per game, falling back to the simulator.
 * To add a game: add its id to `GameId` in shared, write a provider, add a case here.
 *
 *   LoL       LOLESPORTS_API_KEY  -> lolesports.com (full live stats, free)
 *   CS2/VAL   GRID_API_KEY        -> GRID Open Access (rounds + K/D/A, free)
 *             PANDASCORE_TOKEN    -> PandaScore free tier (schedule + map scores)
 *   any       USE_MOCK=1 or no key -> simulator
 */
export function createRegistry(env: NodeJS.ProcessEnv = process.env): ProviderRegistry {
  const forceMock = env.USE_MOCK === '1';
  const reg: ProviderRegistry = new Map();

  reg.set('lol', !forceMock && env.LOLESPORTS_API_KEY ? new LolEsportsProvider(env.LOLESPORTS_API_KEY) : new MockProvider('lol'));

  for (const game of ['cs2', 'valorant'] as const) {
    let p: GameProvider;
    if (!forceMock && env.GRID_API_KEY) p = new GridProvider(game, env.GRID_API_KEY);
    else if (!forceMock && env.PANDASCORE_TOKEN) p = new PandaScoreProvider(game, env.PANDASCORE_TOKEN);
    else p = new MockProvider(game);
    reg.set(game, p);
  }
  return reg;
}
