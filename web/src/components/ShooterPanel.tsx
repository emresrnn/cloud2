import { Link } from 'react-router-dom';
import type { MatchDetail, RoundResult, ShooterFrame, ShooterPlayerState } from '@esp/shared';
import { signed } from '../lib/format';

const REASON: Record<NonNullable<RoundResult['reason']>, string> = {
  elimination: 'Elimination',
  bomb: 'Bomb exploded',
  defuse: 'Defused',
  time: 'Time ran out',
};
const REASON_SHORT: Record<NonNullable<RoundResult['reason']>, string> = { elimination: 'E', bomb: 'B', defuse: 'D', time: 'T' };

export function ShooterPanel({ match, frame }: { match: MatchDetail; frame: ShooterFrame }) {
  const val = match.game === 'valorant';
  const finished = match.maps.find((m) => m.number === frame.mapNumber)?.status === 'finished';
  return (
    <div className="panel-stack">
      <div className="map-score">
        <div className="map-score-side">
          <span className="t0 strong">{match.teams[0].team.code}</span>
          <span className="muted side">{frame.teams[0].side}</span>
        </div>
        <div className="map-score-mid">
          <div className="muted">
            Map {frame.mapNumber} · {frame.mapName}
          </div>
          <div className="map-score-num mono">
            <b className="t0">{frame.teams[0].score}</b>
            <span className="muted">-</span>
            <b className="t1">{frame.teams[1].score}</b>
          </div>
          <div className="muted">{finished ? 'Map finished' : `Round ${frame.round}`}</div>
        </div>
        <div className="map-score-side right">
          <span className="t1 strong">{match.teams[1].team.code}</span>
          <span className="muted side">{frame.teams[1].side}</span>
        </div>
      </div>

      {frame.rounds.length > 0 && <RoundStrip rounds={frame.rounds} codes={[match.teams[0].team.code, match.teams[1].team.code]} />}

      {([0, 1] as const).map((ti) => (
        <PlayerTable
          key={ti}
          match={match}
          team={ti}
          val={val}
          players={frame.players.filter((p) => p.teamIndex === ti)}
          live={!finished}
        />
      ))}
    </div>
  );
}

function RoundStrip({ rounds, codes }: { rounds: RoundResult[]; codes: [string, string] }) {
  // Regulation halves are 12 rounds; overtime goes in its own group.
  const groups = [rounds.slice(0, 12), rounds.slice(12, 24), rounds.slice(24)].filter((g) => g.length);
  return (
    <div className="rounds" aria-label="Round history">
      {groups.map((g, gi) => (
        <div className="rounds-group" key={gi}>
          {g.map((r) => (
            <span
              key={r.number}
              className={`round round-t${r.winner}`}
              title={`Round ${r.number}: ${codes[r.winner]}${r.reason ? ` · ${REASON[r.reason]}` : ''}`}
            >
              {r.reason ? REASON_SHORT[r.reason] : ''}
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

function PlayerTable({
  match,
  team,
  players,
  val,
  live,
}: {
  match: MatchDetail;
  team: 0 | 1;
  players: ShooterPlayerState[];
  val: boolean;
  live: boolean;
}) {
  const hasRate = players.some((p) => (val ? p.acs : p.adr) !== undefined);
  const hasHs = players.some((p) => p.hsPercent !== undefined);
  const hasMoney = !val && players.some((p) => p.money !== undefined);
  const sorted = [...players].sort((a, b) => (val ? (b.acs ?? 0) - (a.acs ?? 0) : b.kills - a.kills));
  return (
    <div className="table-wrap">
      <table className="data">
        <caption className={`t${team}`}>{match.teams[team].team.name}</caption>
        <thead>
          <tr>
            <th className="left">Player</th>
            {val && <th className="left">Agent</th>}
            <th>K</th>
            <th>D</th>
            <th>A</th>
            <th>+/-</th>
            {hasRate && <th>{val ? 'ACS' : 'ADR'}</th>}
            {hasHs && <th className="hide-sm">HS%</th>}
            {hasMoney && <th className="hide-sm">Money</th>}
          </tr>
        </thead>
        <tbody>
          {sorted.map((p) => {
            const diff = p.kills - p.deaths;
            return (
              <tr key={p.playerId} className={live && p.alive === false ? 'dead' : ''}>
                <td className="left">
                  <Link to={`/player/${match.game}/${encodeURIComponent(p.playerId)}`}>{p.name}</Link>
                </td>
                {val && <td className="left">{p.agent ?? '-'}</td>}
                <td>{p.kills}</td>
                <td>{p.deaths}</td>
                <td>{p.assists}</td>
                <td className={diff > 0 ? 'pos' : diff < 0 ? 'neg' : ''}>{signed(diff)}</td>
                {hasRate && <td>{(val ? p.acs : p.adr) ?? '-'}</td>}
                {hasHs && <td className="hide-sm">{p.hsPercent ?? '-'}%</td>}
                {hasMoney && <td className="hide-sm mono">${p.money?.toLocaleString() ?? '-'}</td>}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
