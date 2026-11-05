import type {
  LolFrame,
  LolPlayerState,
  LolTeamState,
  RoundResult,
  ShooterFrame,
  ShooterPlayerState,
} from '@esp/shared';
import { LOL_CHAMPIONS, LOL_DRAGONS, LOL_ITEMS, LOL_ROLES, VALORANT_AGENTS } from './data.js';
import type { Rng } from './rng.js';

export interface SimRosterPlayer {
  id: string;
  name: string;
  teamIndex: 0 | 1;
}

/** One map (shooters) or game (LoL) being simulated step by step. */
export interface MapSim {
  readonly finished: boolean;
  readonly winner: 0 | 1 | undefined;
  readonly score: [number, number];
  step(rng: Rng): void;
  frame(mapNumber: number, now: number): LolFrame | ShooterFrame;
  /** Per-player stat lines for the player page. */
  playerStats(): Map<string, Record<string, number | string>>;
}

// ---------------- League of Legends ----------------

const LOL_STEP_SECONDS = 15;

export class LolGameSim implements MapSim {
  gameTime = 0;
  teams: [LolTeamState, LolTeamState];
  players: (LolPlayerState & { strength: number })[];
  goldHistory: { t: number; diff: number }[] = [];
  finished = false;
  winner: 0 | 1 | undefined;

  constructor(rng: Rng, roster: SimRosterPlayer[], private readonly edge: number) {
    this.teams = [this.emptyTeam('blue'), this.emptyTeam('red')];
    const picked = new Set<string>();
    this.players = roster.map((p, i) => {
      const role = LOL_ROLES[i % 5];
      let champion = rng.pick(LOL_CHAMPIONS[role]);
      while (picked.has(champion)) champion = rng.pick(LOL_CHAMPIONS[role]);
      picked.add(champion);
      return {
        playerId: p.id,
        name: p.name,
        teamIndex: p.teamIndex,
        role,
        champion,
        level: 1,
        kills: 0,
        deaths: 0,
        assists: 0,
        cs: 0,
        gold: 500,
        items: [],
        strength: 1,
      };
    });
    this.sumGold();
  }

  get score(): [number, number] {
    return [this.teams[0].kills, this.teams[1].kills];
  }

  private emptyTeam(side: 'blue' | 'red'): LolTeamState {
    return { side, gold: 0, kills: 0, towers: 0, inhibitors: 0, barons: 0, dragons: [] };
  }

  private sumGold() {
    for (const t of [0, 1] as const) {
      this.teams[t].gold = this.players.filter((p) => p.teamIndex === t).reduce((s, p) => s + p.gold, 0);
    }
  }

  step(rng: Rng): void {
    if (this.finished) return;
    this.gameTime += LOL_STEP_SECONDS;
    const minutes = this.gameTime / 60;
    if (this.gameTime < 90) {
      this.sumGold();
      return;
    }

    // Farm and passive gold.
    for (const p of this.players) {
      const csGain = p.role === 'Support' ? (rng.chance(0.2) ? 1 : 0) : rng.int(1, 3) + (p.role === 'Jungle' ? 0 : 1);
      p.cs += csGain;
      p.gold += csGain * 21 + 30;
      p.level = Math.min(18, 1 + Math.floor(Math.sqrt(minutes * 9)));
    }

    // Lead feeds on itself a little, plus a fixed pre-match edge for team 0.
    const goldDiff = this.teams[0].gold - this.teams[1].gold;
    const p0 = clamp(0.5 + this.edge + goldDiff / 40000, 0.2, 0.8);

    if (rng.chance(0.22 + minutes / 200)) {
      const winners: 0 | 1 = rng.chance(p0) ? 0 : 1;
      const kills = rng.chance(0.25) ? rng.int(2, 4) : 1;
      for (let k = 0; k < kills; k++) this.kill(rng, winners);
    }

    if (minutes > 6 && rng.chance(0.06)) {
      const t: 0 | 1 = rng.chance(p0) ? 0 : 1;
      if (this.teams[t].towers < 11) {
        this.teams[t].towers += 1;
        this.giveTeam(t, 250);
        if (this.teams[t].towers >= 6 && this.teams[t].inhibitors < 3 && rng.chance(0.4)) {
          this.teams[t].inhibitors += 1;
        }
      }
    }

    const dragons = this.teams[0].dragons.length + this.teams[1].dragons.length;
    if (minutes > 5 + dragons * 5 && rng.chance(0.25)) {
      const t: 0 | 1 = rng.chance(p0) ? 0 : 1;
      this.teams[t].dragons.push(rng.pick(LOL_DRAGONS));
      this.giveTeam(t, 120);
    }

    if (minutes > 20 && rng.chance(0.03)) {
      const t: 0 | 1 = rng.chance(p0) ? 0 : 1;
      this.teams[t].barons += 1;
      this.giveTeam(t, 300);
    }

    for (const p of this.players) {
      p.items = LOL_ITEMS.slice(0, Math.min(6, Math.floor(p.gold / 2200))).map(
        (_, i) => LOL_ITEMS[(i * 3 + p.champion.length) % LOL_ITEMS.length],
      );
    }

    this.sumGold();
    if (this.gameTime % 60 === 0) {
      this.goldHistory.push({ t: this.gameTime, diff: this.teams[0].gold - this.teams[1].gold });
    }

    // End condition: someone has inhibitors down late, or the game drags on.
    for (const t of [0, 1] as const) {
      if (this.teams[t].inhibitors >= 1 && minutes > 25 && rng.chance(0.08)) {
        this.finish(t);
        return;
      }
    }
    if (minutes > 42) this.finish(this.teams[0].gold >= this.teams[1].gold ? 0 : 1);
  }

  private kill(rng: Rng, team: 0 | 1) {
    const own = this.players.filter((p) => p.teamIndex === team);
    const enemy = this.players.filter((p) => p.teamIndex !== team);
    const killer = rng.pick(own.filter((p) => p.role !== 'Support').concat(own[0]));
    const victim = rng.pick(enemy);
    killer.kills += 1;
    killer.gold += 300;
    victim.deaths += 1;
    for (const p of rng.shuffle(own.filter((p) => p !== killer)).slice(0, rng.int(0, 3))) {
      p.assists += 1;
      p.gold += 75;
    }
    this.teams[team].kills += 1;
  }

  private giveTeam(team: 0 | 1, gold: number) {
    for (const p of this.players) if (p.teamIndex === team) p.gold += gold;
  }

  private finish(winner: 0 | 1) {
    this.finished = true;
    this.winner = winner;
    this.sumGold();
    this.goldHistory.push({ t: this.gameTime, diff: this.teams[0].gold - this.teams[1].gold });
  }

  frame(mapNumber: number, now: number): LolFrame {
    return {
      kind: 'lol',
      mapNumber,
      updatedAt: new Date(now).toISOString(),
      gameTime: this.gameTime,
      state: this.finished ? 'finished' : 'in_game',
      teams: [{ ...this.teams[0], dragons: [...this.teams[0].dragons] }, { ...this.teams[1], dragons: [...this.teams[1].dragons] }],
      players: this.players.map(({ strength: _s, ...p }) => ({ ...p, items: [...p.items] })),
      goldHistory: [...this.goldHistory],
    };
  }

  playerStats() {
    const out = new Map<string, Record<string, number | string>>();
    for (const p of this.players) {
      out.set(p.playerId, { Champion: p.champion, K: p.kills, D: p.deaths, A: p.assists, CS: p.cs, Gold: p.gold });
    }
    return out;
  }
}

// ---------------- CS2 / Valorant ----------------

interface ShooterPlayerSim extends ShooterPlayerState {
  damage: number;
  headshots: number;
  combat: number;
  aim: number;
}

export class ShooterMapSim implements MapSim {
  round = 0;
  scores: [number, number] = [0, 0];
  rounds: RoundResult[] = [];
  players: ShooterPlayerSim[];
  finished = false;
  winner: 0 | 1 | undefined;

  constructor(
    rng: Rng,
    roster: SimRosterPlayer[],
    readonly mapName: string,
    private readonly variant: 'cs2' | 'valorant',
    private readonly edge: number,
  ) {
    const agents = rng.shuffle(VALORANT_AGENTS);
    this.players = roster.map((p, i) => ({
      playerId: p.id,
      name: p.name,
      teamIndex: p.teamIndex,
      agent: variant === 'valorant' ? agents[i % agents.length] : undefined,
      kills: 0,
      deaths: 0,
      assists: 0,
      damage: 0,
      headshots: 0,
      combat: 0,
      alive: true,
      money: variant === 'cs2' ? 800 : 800,
      aim: 0.8 + rng.next() * 0.4,
    }));
  }

  get score(): [number, number] {
    return this.scores;
  }

  /** Team 0 starts CT / defense, sides swap after 12 rounds and every 3 in overtime. */
  sides(): [string, string] {
    const [a, b] = this.variant === 'cs2' ? ['CT', 'T'] : ['DEF', 'ATK'];
    const r = this.round;
    let swapped = r >= 12;
    if (r >= 24) swapped = Math.floor((r - 24) / 3) % 2 === 0;
    return swapped ? [b, a] : [a, b];
  }

  step(rng: Rng): void {
    if (this.finished) return;
    const winner: 0 | 1 = rng.chance(clamp(0.5 + this.edge, 0.25, 0.75)) ? 0 : 1;
    const loser = winner === 0 ? 1 : 0;
    const winners = this.players.filter((p) => p.teamIndex === winner);
    const losers = this.players.filter((p) => p.teamIndex === loser);
    for (const p of this.players) p.alive = true;

    const loserDeaths = 5 - (rng.chance(0.3) ? rng.int(1, 2) : 0);
    const winnerDeaths = rng.int(0, Math.min(4, loserDeaths));

    const weighted = (team: ShooterPlayerSim[]) => {
      const total = team.reduce((s, p) => s + p.aim, 0);
      let r = rng.next() * total;
      for (const p of team) {
        r -= p.aim;
        if (r <= 0) return p;
      }
      return team[team.length - 1];
    };
    const credit = (killer: ShooterPlayerSim, victim: ShooterPlayerSim, team: ShooterPlayerSim[]) => {
      killer.kills += 1;
      killer.damage += rng.int(100, 140);
      killer.combat += 150 + rng.int(0, 60);
      if (rng.chance(0.45)) killer.headshots += 1;
      victim.deaths += 1;
      victim.alive = false;
      const helper = team.find((p) => p !== killer && rng.chance(0.25));
      if (helper) {
        helper.assists += 1;
        helper.damage += rng.int(20, 70);
        helper.combat += 25;
      }
    };

    rng.shuffle(losers).slice(0, loserDeaths).forEach((v) => credit(weighted(winners), v, winners));
    rng.shuffle(winners).slice(0, winnerDeaths).forEach((v) => credit(weighted(losers), v, losers));
    for (const p of this.players) p.damage += rng.int(0, 30);

    const attackers = this.sides()[winner] === 'T' || this.sides()[winner] === 'ATK';
    const reason: RoundResult['reason'] =
      loserDeaths < 5 ? (attackers ? 'bomb' : rng.chance(0.5) ? 'defuse' : 'time') : 'elimination';

    this.round += 1;
    this.scores[winner] += 1;
    this.rounds.push({ number: this.round, winner, reason });

    for (const p of this.players) {
      const income = p.teamIndex === winner ? 3250 : 1900;
      // Spend part of the bank on the next buy, keep the rest.
      const bank = Math.min(this.variant === 'cs2' ? 16000 : 9000, (p.money ?? 0) + income);
      p.money = Math.round((bank * (0.15 + rng.next() * 0.5)) / 50) * 50;
    }
    if (this.round === 12 || (this.round > 24 && (this.round - 24) % 3 === 0)) {
      for (const p of this.players) p.money = 800;
    }

    const [a, b] = this.scores;
    const target = 13;
    if ((a >= target || b >= target) && Math.abs(a - b) >= 2) {
      this.finished = true;
      this.winner = a > b ? 0 : 1;
    } else if (this.variant === 'cs2' && this.round >= 24 && Math.abs(a - b) >= 4) {
      this.finished = true;
      this.winner = a > b ? 0 : 1;
    }
  }

  frame(mapNumber: number, now: number): ShooterFrame {
    const rounds = Math.max(1, this.round);
    const sides = this.sides();
    return {
      kind: 'shooter',
      mapNumber,
      updatedAt: new Date(now).toISOString(),
      mapName: this.mapName,
      round: this.finished ? this.round : this.round + 1,
      teams: [
        { score: this.scores[0], side: sides[0] },
        { score: this.scores[1], side: sides[1] },
      ],
      rounds: [...this.rounds],
      players: this.players.map((p) => ({
        playerId: p.playerId,
        name: p.name,
        teamIndex: p.teamIndex,
        agent: p.agent,
        kills: p.kills,
        deaths: p.deaths,
        assists: p.assists,
        adr: this.variant === 'cs2' ? Math.round(p.damage / rounds) : undefined,
        acs: this.variant === 'valorant' ? Math.round((p.combat + p.damage * 0.5) / rounds) : undefined,
        hsPercent: p.kills ? Math.round((p.headshots / p.kills) * 100) : 0,
        money: p.money,
      })),
    };
  }

  playerStats() {
    const out = new Map<string, Record<string, number | string>>();
    const f = this.frame(0, 0);
    for (const p of f.players) {
      const line: Record<string, number | string> = { Map: this.mapName, K: p.kills, D: p.deaths, A: p.assists };
      if (p.adr !== undefined) line.ADR = p.adr;
      if (p.acs !== undefined) line.ACS = p.acs;
      if (p.agent) line.Agent = p.agent;
      out.set(p.playerId, line);
    }
    return out;
  }
}

function clamp(v: number, min: number, max: number) {
  return Math.max(min, Math.min(max, v));
}
