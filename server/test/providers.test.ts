import { describe, expect, it } from 'vitest';
import { GridProvider } from '../src/providers/grid/GridProvider.js';
import { LolEsportsProvider } from '../src/providers/lol/LolEsportsProvider.js';
import { PandaScoreProvider } from '../src/providers/pandascore/PandaScoreProvider.js';

// Fake fetcher: route by URL substring, return canned JSON shaped like the real APIs.
function fetcher(routes: [RegExp, (url: string, init?: RequestInit) => unknown][]) {
  return (async (url: string, init?: RequestInit) => {
    for (const [re, fn] of routes) if (re.test(url)) return fn(url, init);
    throw new Error(`unexpected ${url}`);
  }) as never;
}

const lolTeams = [
  { id: 't1', name: 'Alpha', code: 'ALP', image: 'a.png', result: { outcome: null, gameWins: 1 } },
  { id: 't2', name: 'Beta', code: 'BET', image: 'b.png', result: { outcome: null, gameWins: 0 } },
];

const participants = (offset: number) =>
  [1, 2, 3, 4, 5].map((i) => ({
    participantId: i + offset,
    esportsPlayerId: `p${i + offset}`,
    summonerName: `TAG Player${i + offset}`,
    championId: 'Orianna',
    role: ['top', 'jungle', 'mid', 'bottom', 'support'][i - 1],
  }));

const windowTeam = (offset: number, kills: number) => ({
  totalGold: 30000 + kills * 100,
  inhibitors: 0,
  towers: 3,
  barons: 0,
  totalKills: kills,
  dragons: ['ocean'],
  participants: [1, 2, 3, 4, 5].map((i) => ({ participantId: i + offset, totalGold: 6000, level: 12, kills: 1, deaths: 1, assists: 2, creepScore: 150 })),
});

describe('LolEsportsProvider', () => {
  it('normalizes schedule, event details and the live feed', async () => {
    const p = new LolEsportsProvider(
      'key',
      fetcher([
        [/getSchedule/, () => ({ data: { schedule: { events: [{ startTime: '2026-11-05T10:00:00Z', state: 'inProgress', type: 'match', blockName: 'Week 1', league: { name: 'LCK' }, match: { id: 'm1', teams: lolTeams, strategy: { type: 'bestOf', count: 3 } }, streams: [{ provider: 'twitch', parameter: 'lck' }] }] } } })],
        [/getLive/, () => ({ data: { schedule: { events: null } } })],
        [/getEventDetails/, () => ({ data: { event: { id: 'm1', league: { name: 'LCK' }, match: { strategy: { count: 3 }, teams: lolTeams, games: [
          { number: 1, id: 'g1', state: 'completed', teams: [] },
          { number: 2, id: 'g2', state: 'inProgress', teams: [] },
          { number: 3, id: 'g3', state: 'unstarted', teams: [] },
        ] } } } })],
        [/window\/g2\?/, () => ({
          esportsGameId: 'g2',
          // Team t2 is on blue side this game: team indexes must follow the match, not the side.
          gameMetadata: { blueTeamMetadata: { esportsTeamId: 't2', participantMetadata: participants(0) }, redTeamMetadata: { esportsTeamId: 't1', participantMetadata: participants(5) } },
          frames: [{ rfc460Timestamp: '2026-11-05T10:20:00Z', gameState: 'in_game', blueTeam: windowTeam(0, 4), redTeam: windowTeam(5, 9) }],
        })],
        [/window\/g2$/, () => ({ frames: [{ rfc460Timestamp: '2026-11-05T10:00:00Z' }] })],
        [/details\/g2/, () => ({ frames: [{ participants: [{ participantId: 1, items: [3078, 1001], level: 12, creepScore: 150, totalGoldEarned: 6000 }] }] })],
      ]),
    );
    const [summary] = await p.listMatches();
    expect(summary).toMatchObject({ id: 'm1', status: 'live', bestOf: 3, league: 'LCK', streamUrl: 'https://twitch.tv/lck' });

    const d = (await p.getMatch('m1'))!;
    expect(d.teams[0].score).toBe(1);
    expect(d.maps.map((m) => m.status)).toEqual(['finished', 'live', 'upcoming']);
    const f = d.live!;
    if (f.kind !== 'lol') throw new Error('expected lol');
    expect(f.mapNumber).toBe(2);
    expect(f.gameTime).toBe(1200);
    expect(f.teams[0]).toMatchObject({ side: 'red', kills: 9 });
    expect(f.teams[1]).toMatchObject({ side: 'blue', kills: 4 });
    const p1 = f.players.find((x) => x.playerId === 'p1')!;
    expect(p1).toMatchObject({ name: 'Player1', teamIndex: 1, role: 'Top', items: ['3078', '1001'] });
    expect(f.players.find((x) => x.playerId === 'p4')!.role).toBe('Bot');
    expect(f.players[0].teamIndex).toBe(0);
  });
});

describe('PandaScoreProvider', () => {
  it('maps matches and per-map winners', async () => {
    const raw = {
      id: 99,
      status: 'running',
      begin_at: '2026-11-05T12:00:00Z',
      scheduled_at: null,
      number_of_games: 3,
      league: { name: 'ESL Pro League' },
      serie: { full_name: 'Season 22' },
      opponents: [
        { opponent: { id: 1, name: 'Team One', acronym: 'ONE', image_url: null } },
        { opponent: { id: 2, name: 'Team Two', acronym: null, image_url: null } },
      ],
      results: [{ team_id: 1, score: 1 }, { team_id: 2, score: 0 }],
      winner_id: null,
      games: [
        { position: 2, status: 'running', winner: { id: null }, map: { name: 'Nuke' } },
        { position: 1, status: 'finished', winner: { id: 1 }, map: { name: 'Mirage' } },
      ],
    };
    const seen: string[] = [];
    const p = new PandaScoreProvider('cs2', 'tok', fetcher([[/matches\/99/, (u, init) => { seen.push(u); expect((init!.headers as Record<string, string>).Authorization).toBe('Bearer tok'); return raw; }]]));
    const d = (await p.getMatch('99'))!;
    expect(d).toMatchObject({ status: 'live', coverage: 'scores', league: 'ESL Pro League', stage: 'Season 22' });
    expect(d.teams[1].team.code).toBe('Team Two');
    expect(d.maps).toEqual([
      { number: 1, name: 'Mirage', status: 'finished', score: [0, 0], winner: 0 },
      { number: 2, name: 'Nuke', status: 'live', score: [0, 0], winner: undefined },
    ]);
  });
});

describe('GridProvider', () => {
  it('builds a shooter frame from series state', async () => {
    const series = { id: 's1', startTimeScheduled: new Date(Date.now() - 3600_000).toISOString(), format: { nameShortened: 'Bo3' }, tournament: { name: 'Major', nameShortened: 'MJR' }, teams: [{ baseInfo: { id: 'A', name: 'Ay' } }, { baseInfo: { id: 'B', name: 'Bee' } }] };
    const players = (t: string) => [1, 2, 3, 4, 5].map((i) => ({ id: `${t}${i}`, name: `${t}-${i}`, kills: i, deaths: 2, killAssistsGiven: 1 }));
    const state = {
      id: 's1', started: true, finished: false,
      teams: [{ id: 'B', name: 'Bee', score: 0, won: false }, { id: 'A', name: 'Ay', score: 1, won: false }],
      games: [
        { sequenceNumber: 1, started: true, finished: true, map: { name: 'Inferno' }, teams: [{ id: 'A', name: 'Ay', side: 'ct', score: 13, won: true, players: players('A') }, { id: 'B', name: 'Bee', side: 't', score: 7, won: false, players: players('B') }], segments: [] },
        { sequenceNumber: 2, started: true, finished: false, map: { name: 'Ancient' }, teams: [{ id: 'B', name: 'Bee', side: 'ct', score: 2, won: false, players: players('B') }, { id: 'A', name: 'Ay', side: 't', score: 1, won: false, players: players('A') }],
          segments: [{ sequenceNumber: 1, teams: [{ id: 'A', won: true }, { id: 'B', won: false }] }, { sequenceNumber: 2, teams: [{ id: 'B', won: true }] }, { sequenceNumber: 3, teams: [{ id: 'B', won: true }] }, { sequenceNumber: 4, teams: [{ id: 'A', won: false }] }] },
      ],
    };
    const p = new GridProvider('cs2', 'k', fetcher([
      [/central-data/, () => ({ data: { allSeries: { edges: [{ node: series }] } } })],
      [/series-state/, () => ({ data: { seriesState: state } })],
    ]));
    const d = (await p.getMatch('s1'))!;
    expect(d).toMatchObject({ status: 'live', bestOf: 3, league: 'MJR' });
    expect(d.teams.map((t) => t.score)).toEqual([1, 0]);
    expect(d.maps[0]).toMatchObject({ name: 'Inferno', score: [13, 7], winner: 0 });
    const f = d.live!;
    if (f.kind !== 'shooter') throw new Error('expected shooter');
    expect(f.mapName).toBe('Ancient');
    expect(f.teams).toEqual([{ score: 1, side: 'T' }, { score: 2, side: 'CT' }]);
    expect(f.rounds.map((r) => r.winner)).toEqual([0, 1, 1]);
    expect(f.round).toBe(4);
    expect(f.players.filter((x) => x.teamIndex === 0).map((x) => x.playerId)).toEqual(['A1', 'A2', 'A3', 'A4', 'A5']);
  });
});
