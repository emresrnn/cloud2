import { Link } from 'react-router-dom';
import type { LolFrame, LolPlayerState, MatchDetail } from '@esp/shared';
import { clock, gold } from '../lib/format';
import { GoldChart } from './GoldChart';

export function LolPanel({ match, frame }: { match: MatchDetail; frame: LolFrame }) {
  const names: [string, string] = [match.teams[0].team.code, match.teams[1].team.code];
  return (
    <div className="panel-stack">
      <div className="lol-head">
        <div className="lol-clock">
          <span className="muted">Game {frame.mapNumber}</span>
          <b className="mono">{clock(frame.gameTime)}</b>
          {frame.state !== 'in_game' && <span className="muted">{frame.state === 'paused' ? 'Paused' : 'Finished'}</span>}
        </div>
        <table className="stat-compare">
          <thead>
            <tr>
              <th />
              <th className="t0">{names[0]}</th>
              <th className="t1">{names[1]}</th>
            </tr>
          </thead>
          <tbody>
            <Row label="Side" a={cap(frame.teams[0].side)} b={cap(frame.teams[1].side)} />
            <Row label="Gold" a={gold(frame.teams[0].gold)} b={gold(frame.teams[1].gold)} hi={cmp(frame.teams[0].gold, frame.teams[1].gold)} />
            <Row label="Kills" a={frame.teams[0].kills} b={frame.teams[1].kills} hi={cmp(frame.teams[0].kills, frame.teams[1].kills)} />
            <Row label="Towers" a={frame.teams[0].towers} b={frame.teams[1].towers} hi={cmp(frame.teams[0].towers, frame.teams[1].towers)} />
            <Row label="Dragons" a={frame.teams[0].dragons.length} b={frame.teams[1].dragons.length} hi={cmp(frame.teams[0].dragons.length, frame.teams[1].dragons.length)} />
            <Row label="Barons" a={frame.teams[0].barons} b={frame.teams[1].barons} />
            <Row label="Inhibitors" a={frame.teams[0].inhibitors} b={frame.teams[1].inhibitors} />
          </tbody>
        </table>
      </div>

      <GoldChart points={frame.goldHistory} names={names} />

      {([0, 1] as const).map((ti) => (
        <PlayerTable key={ti} match={match} team={ti} players={frame.players.filter((p) => p.teamIndex === ti)} />
      ))}
    </div>
  );
}

function PlayerTable({ match, team, players }: { match: MatchDetail; team: 0 | 1; players: LolPlayerState[] }) {
  return (
    <div className="table-wrap">
      <table className="data">
        <caption className={`t${team}`}>{match.teams[team].team.name}</caption>
        <thead>
          <tr>
            <th className="left">Player</th>
            <th className="left">Champion</th>
            <th className="hide-sm">Lvl</th>
            <th>K / D / A</th>
            <th>CS</th>
            <th>Gold</th>
            <th className="left hide-sm">Items</th>
          </tr>
        </thead>
        <tbody>
          {players.map((p) => (
            <tr key={p.playerId}>
              <td className="left">
                <span className="role muted">{p.role}</span>
                <Link to={`/player/lol/${encodeURIComponent(p.playerId)}`}>{p.name}</Link>
              </td>
              <td className="left">{p.champion}</td>
              <td className="hide-sm">{p.level}</td>
              <td>
                {p.kills} / {p.deaths} / {p.assists}
              </td>
              <td>{p.cs}</td>
              <td>{gold(p.gold)}</td>
              <td className="left hide-sm items">{p.items.length ? p.items.join(', ') : <span className="muted">-</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Row({ label, a, b, hi }: { label: string; a: string | number; b: string | number; hi?: 0 | 1 }) {
  return (
    <tr>
      <th className="left muted">{label}</th>
      <td className={hi === 0 ? 'lead' : ''}>{a}</td>
      <td className={hi === 1 ? 'lead' : ''}>{b}</td>
    </tr>
  );
}

const cmp = (a: number, b: number): 0 | 1 | undefined => (a > b ? 0 : b > a ? 1 : undefined);
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
