import { Link } from 'react-router-dom';
import type { MatchSummary } from '@esp/shared';
import { startLabel } from '../lib/format';
import { GameTag, LiveBadge, TeamLogo } from './GameTag';

export function MatchRow({ m, showGame = true }: { m: MatchSummary; showGame?: boolean }) {
  const [a, b] = m.teams;
  const showScore = m.status !== 'upcoming';
  return (
    <Link to={`/match/${m.game}/${encodeURIComponent(m.id)}`} className={`mrow mrow-${m.status}`}>
      <span className="mrow-time">{m.status === 'live' ? <LiveBadge /> : startLabel(m.startTime)}</span>
      {showGame && <GameTag game={m.game} />}
      <span className={`mrow-team mrow-team-a ${m.winner === 1 ? 'lost' : ''}`}>
        <span className="ellipsis">{a.team.name}</span>
        <TeamLogo src={a.team.logo} code={a.team.code} />
      </span>
      <span className="mrow-score">
        {showScore ? (
          <>
            <b className={m.winner === 0 ? 'win' : ''}>{a.score}</b>
            <span className="muted">:</span>
            <b className={m.winner === 1 ? 'win' : ''}>{b.score}</b>
          </>
        ) : (
          <span className="muted">vs</span>
        )}
      </span>
      <span className={`mrow-team mrow-team-b ${m.winner === 0 ? 'lost' : ''}`}>
        <TeamLogo src={b.team.logo} code={b.team.code} />
        <span className="ellipsis">{b.team.name}</span>
      </span>
      <span className="mrow-meta ellipsis">
        {m.league}
        {m.stage ? <span className="muted"> · {m.stage}</span> : null}
      </span>
      <span className="mrow-bo muted">Bo{m.bestOf}</span>
    </Link>
  );
}
