import { Link, useParams } from 'react-router-dom';
import type { TeamDetail } from '@esp/shared';
import { GameTag, TeamLogo } from '../components/GameTag';
import { MatchRow } from '../components/MatchRow';
import { t } from '../lib/strings';
import { useFetch } from '../lib/useFetch';

export function TeamPage() {
  const { game = '', id = '' } = useParams();
  const { data: team, error, loading } = useFetch<TeamDetail>(`/api/teams/${game}/${encodeURIComponent(id)}`, 30_000);

  if (loading && !team) return <p className="muted">Loading…</p>;
  if (!team) return <p className="notice">{error ?? t.notFound}</p>;

  return (
    <div className="profile">
      <div className="crumbs muted">
        <GameTag game={team.game} />
        <span>{team.code}</span>
      </div>
      <h1 className="page-title team-title">
        <TeamLogo src={team.logo} code={team.code} />
        {team.name}
      </h1>

      {team.roster.length > 0 && (
        <>
          <h2 className="section-title">{t.roster}</h2>
          <ul className="roster">
            {team.roster.map((p) => (
              <li key={p.id}>
                <Link to={`/player/${team.game}/${encodeURIComponent(p.id)}`}>{p.name}</Link>
                {p.role && <span className="muted"> {p.role}</span>}
              </li>
            ))}
          </ul>
        </>
      )}

      <h2 className="section-title">{t.recentMatches}</h2>
      {team.recent.length ? (
        <div className="mlist">
          {team.recent.map((m) => (
            <MatchRow key={m.id} m={m} showGame={false} />
          ))}
        </div>
      ) : (
        <p className="muted">No matches found.</p>
      )}
      <p className="muted small">
        {t.source}: {team.source}
      </p>
    </div>
  );
}
