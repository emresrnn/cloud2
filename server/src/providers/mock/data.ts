import type { GameId } from '@esp/shared';

// Fictional teams and players for the simulator. Any resemblance to real
// rosters is accidental.

export interface MockTeamSeed {
  name: string;
  code: string;
  players: string[];
}

export const MOCK_TEAMS: Record<GameId, MockTeamSeed[]> = {
  lol: [
    { name: 'Northwind', code: 'NWD', players: ['Brakk', 'Lumen', 'Veyra', 'Osk', 'Tidal'] },
    { name: 'Ember Rise', code: 'EMB', players: ['Kael', 'Sorrow', 'Pyx', 'Hanzo', 'Mireo'] },
    { name: 'Granite Lions', code: 'GRL', players: ['Stoneface', 'Quill', 'Nuro', 'Bastion', 'Lark'] },
    { name: 'Halcyon', code: 'HLC', players: ['Arden', 'Vix', 'Calder', 'Sunny', 'Mote'] },
    { name: 'Red Meridian', code: 'RMD', players: ['Torva', 'Iris', 'Fenn', 'Dace', 'Ruo'] },
    { name: 'Polar Owls', code: 'POW', players: ['Frostbit', 'Kiro', 'Alder', 'Wisp', 'Jun'] },
    { name: 'Cinder Club', code: 'CDC', players: ['Ashe1', 'Mako', 'Rennick', 'Tove', 'Pell'] },
    { name: 'Vantage', code: 'VTG', players: ['Orrin', 'Silt', 'Grey', 'Noct', 'Elm'] },
  ],
  cs2: [
    { name: 'Iron Harbor', code: 'IRH', players: ['dusk', 'kovac', 'mrz', 'tallo', 'Seb'] },
    { name: 'Nine Lines', code: 'NNL', players: ['frek', 'ollie', 'zanko', 'Hask', 'jVo'] },
    { name: 'Blackpine', code: 'BKP', players: ['Ryn', 'potsi', 'b1ade', 'Mortz', 'kalle'] },
    { name: 'Static Union', code: 'STU', players: ['nyx', 'Draven', 'k0ra', 'Liev', 'tomm'] },
    { name: 'Orbital', code: 'ORB', players: ['astr', 'Velk', 'qqz', 'miro', 'Benn'] },
    { name: 'Copper Wolves', code: 'CPW', players: ['ruskin', 'Jax', 'fleek', 'Odo', 'samu'] },
  ],
  valorant: [
    { name: 'Paper Tigers', code: 'PTG', players: ['Kenji', 'Moss', 'raze0', 'Lune', 'Ty'] },
    { name: 'Saltwater', code: 'SLT', players: ['Corvo', 'Bix', 'aimi', 'Nord', 'Pax'] },
    { name: 'Lowkey', code: 'LWK', players: ['Shiro', 'Delta', 'yuno', 'Kass', 'Remy'] },
    { name: 'Vector Seven', code: 'VS7', players: ['Ozzi', 'Tamsin', 'Hyde', 'kuro', 'Lev'] },
    { name: 'Driftwood', code: 'DRW', players: ['Mika', 'Bram', 'zeal', 'Onyx', 'Pip'] },
    { name: 'Hollow Point', code: 'HLP', players: ['Vale', 'Sora', 'gekko', 'Rook', 'Ilya'] },
  ],
};

export const MOCK_LEAGUES: Record<GameId, string[]> = {
  lol: ['Northern League', 'Continental Cup'],
  cs2: ['Open Masters', 'Harbor Series'],
  valorant: ['Challengers Circuit', 'Spike Open'],
};

export const LOL_ROLES = ['Top', 'Jungle', 'Mid', 'Bot', 'Support'];

export const LOL_CHAMPIONS: Record<string, string[]> = {
  Top: ['Ornn', 'Jax', 'Renekton', "K'Sante", 'Aatrox', 'Gnar', 'Camille'],
  Jungle: ['Vi', 'Sejuani', 'Lee Sin', 'Xin Zhao', 'Maokai', 'Viego', 'Wukong'],
  Mid: ['Orianna', 'Azir', 'Ahri', 'Syndra', 'Taliyah', 'Sylas', 'Corki'],
  Bot: ['Kalista', 'Varus', 'Xayah', 'Jinx', 'Ezreal', 'Aphelios', 'Zeri'],
  Support: ['Rakan', 'Nautilus', 'Rell', 'Alistar', 'Braum', 'Leona', 'Renata Glasc'],
};

export const LOL_ITEMS = [
  'Doran’s Blade', 'Boots', 'Long Sword', 'Kraken Slayer', 'Infinity Edge',
  'Sunfire Aegis', 'Black Cleaver', 'Luden’s Companion', 'Zhonya’s Hourglass',
  'Rabadon’s Deathcap', 'Locket', 'Knight’s Vow', 'Guardian Angel', 'Thornmail',
];

export const LOL_DRAGONS = ['infernal', 'mountain', 'ocean', 'cloud', 'hextech', 'chemtech'];

export const CS2_MAPS = ['Mirage', 'Inferno', 'Nuke', 'Ancient', 'Anubis', 'Dust2', 'Train'];
export const VALORANT_MAPS = ['Ascent', 'Bind', 'Haven', 'Lotus', 'Sunset', 'Split', 'Icebox'];
export const VALORANT_AGENTS = [
  'Jett', 'Raze', 'Omen', 'Sova', 'Killjoy', 'Cypher', 'Skye', 'Viper', 'Fade', 'Breach', 'Gekko', 'Clove',
];
