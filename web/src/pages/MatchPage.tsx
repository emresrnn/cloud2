import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { GAMES, isGameId, type MatchDetail } from '@esp/shared';
import { Chat } from '../components/Chat';
import { GameTag, LiveBadge, TeamLogo } from '../components/GameTag';
import { LolPanel } from '../components/LolPanel';
import { ShooterPanel } from '../components/ShooterPanel';
import { api } from '../lib/api';
import { startLabel } from '../lib/format';
import { socket } from '../lib/socket';
import { t } from '../lib/strings';

export function MatchPage() {
  const params = useParams();
  const rawGame = params.game ?? '';
  const game = isGameId(rawGame) ? rawGame : null;
  const id = params.id ?? '';
  const [match, setMatch] = useState<MatchDetail | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!game) return;
    let alive = true;
    setMatch(null);
    setError(null);

    // HTTP first so the page renders even before the socket is up.
    api<MatchDetail>(`/api/matches/${game}/${encodeURIComponent(id)}`)
      .then((m) => alive && setMatch((cur) => cur ?? m))
      .catch((e) => alive && setError(e.message));

    const room = { game, id };
    const join = () => socket.emit('match:join', room);
    const onUpdate = (m: MatchDetail) => {
      if (m.game === game && m.id === id) setMatch(m);
    };
    socket.on('match:update', onUpdate);
    socket.on('connect', join);
    if (socket.connected) join();
    return () => {
      alive = false;
      socket.off('match:update', onUpdate);
      socket.off('connect', join);
      socket.emit('match:leave', room);
    };
  }, [game, id]);

  if (!game) return <p className="muted">{t.notFound}</p>;

  return (
    <div className="match-layout">
      <div className="match-main">
        {error && !match && <p className="notice">{error}</p>}
        {!match && !error && <p className="muted">Loading…</p>}
        {match && <MatchBody match={match} />}
      </div>
      <aside className="match-side">
        <Chat game={game} matchId={id} />
      </aside>
    </div>
  );
}

function MatchBody({ match }: { match: MatchDetail }) {
  const [a, b] = match.teams;
  const live = match.live;
  return (
    <>
      <div className="crumbs muted">
        <GameTag game={match.game} />
        <span>{match.league}</span>
        {match.stage && <span>· {match.stage}</span>}
        <span>· Bo{match.bestOf}</span>
      </div>

      <section className="scoreboard">
        <TeamHead side={a} game={match.game} lost={match.winner === 1} />
        <div className="scoreboard-mid">
          {match.status === 'upcoming' ? (
            <span className="muted">{startLabel(match.startTime)}</span>
          ) : (
            <span className="series mono">
              <b className={match.winner === 0 ? 'win' : ''}>{a.score}</b>
              <span className="muted">-</span>
              <b className={match.winner === 1 ? 'win' : ''}>{b.score}</b>
            </span>
          )}
          <span className="status">{match.status === 'live' ? <LiveBadge /> : match.status === 'finished' ? 'Final' : 'Upcoming'}</span>
        </div>
        <TeamHead side={b} game={match.game} lost={match.winner === 0} right />
      </section>

      {match.maps.length > 0 && (
        <ol className="maps">
          {match.maps.map((m) => (
            <li key={m.number} className={`map map-${m.status} ${live?.mapNumber === m.number ? 'current' : ''}`}>
              <span className="map-name">{m.name}</span>
              {m.status === 'upcoming' ? (
                <span className="muted">-</span>
              ) : (
                <span className="mono">
                  <span className={m.winner === 0 ? 'win' : ''}>{m.score[0]}</span>
                  {' : '}
                  <span className={m.winner === 1 ? 'win' : ''}>{m.score[1]}</span>
                </span>
              )}
            </li>
          ))}
        </ol>
      )}

      {live?.stale && <p className="notice">{t.stale}</p>}

      {live?.kind === 'lol' && <LolPanel match={match} frame={live} />}
      {live?.kind === 'shooter' && <ShooterPanel match={match} frame={live} />}
      {!live && (
        <p className="notice">
          {match.status === 'upcoming' ? t.notStarted : match.coverage !== 'full' ? t.scoresOnly(match.source) : t.noLiveData}
        </p>
      )}

      <footer className="match-foot muted">
        {t.source}: {match.source}
        {live && <> · updated {new Date(live.updatedAt).toLocaleTimeString()}</>}
        {match.streamUrl && (
          <>
            {' · '}
            <a href={match.streamUrl} target="_blank" rel="noreferrer">
              Stream
            </a>
          </>
        )}
        {' · '}
        {GAMES.find((g) => g.id === match.game)!.name}
      </footer>
    </>
  );
}

function TeamHead({ side, game, lost, right }: { side: MatchDetail['teams'][number]; game: string; lost: boolean; right?: boolean }) {
  return (
    <Link to={`/team/${game}/${encodeURIComponent(side.team.id)}`} className={`team-head ${right ? 'right' : ''} ${lost ? 'lost' : ''}`}>
      <TeamLogo src={side.team.logo} code={side.team.code} />
      <span className="team-name">{side.team.name}</span>
    </Link>
  );
}
