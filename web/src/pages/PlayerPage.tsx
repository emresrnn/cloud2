import { Link, useParams } from 'react-router-dom';
import type { PlayerDetail } from '@esp/shared';
import { GameTag } from '../components/GameTag';
import { shortDate } from '../lib/format';
import { t } from '../lib/strings';
import { useFetch } from '../lib/useFetch';

export function PlayerPage() {
  const { game = '', id = '' } = useParams();
  const { data: p, error, loading } = useFetch<PlayerDetail>(`/api/players/${game}/${encodeURIComponent(id)}`, 30_000);

  if (loading && !p) return <p className="muted">Loading…</p>;
  if (!p) return <p className="notice">{error ?? t.notFound}</p>;

  const columns = [...new Set(p.recent.flatMap((r) => Object.keys(r.stats)))];
  return (
    <div className="profile">
      <div className="crumbs muted">
        <GameTag game={p.game} />
        {p.team && (
          <Link to={`/team/${p.game}/${encodeURIComponent(p.team.id)}`}>{p.team.name}</Link>
        )}
      </div>
      <h1 className="page-title">{p.name}</h1>
      <dl className="facts">
        {p.realName && <Fact k="Name" v={p.realName} />}
        {p.role && <Fact k="Role" v={p.role} />}
        {p.country && <Fact k="Country" v={p.country} />}
        {p.team && <Fact k="Team" v={p.team.name} />}
      </dl>
      {p.liveMatchId && (
        <p>
          <Link className="btn" to={`/match/${p.game}/${encodeURIComponent(p.liveMatchId)}`}>
            {t.playingNow}
          </Link>
        </p>
      )}

      <h2 className="section-title">{t.recentMatches}</h2>
      {p.recent.length === 0 ? (
        <p className="muted">No finished matches in the data yet.</p>
      ) : (
        <div className="table-wrap">
          <table className="data">
            <thead>
              <tr>
                <th className="left">Date</th>
                <th className="left">Opponent</th>
                <th>Result</th>
                {columns.map((c) => (
                  <th key={c} className={typeof p.recent[0].stats[c] === 'string' ? 'left' : ''}>
                    {c}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {p.recent.map((r, i) => (
                <tr key={`${r.matchId}-${i}`}>
                  <td className="left muted">{shortDate(r.date)}</td>
                  <td className="left">
                    <Link to={`/match/${p.game}/${encodeURIComponent(r.matchId)}`}>{r.opponent}</Link>
                  </td>
                  <td className={r.result === 'W' ? 'pos' : r.result === 'L' ? 'neg' : ''}>{r.result ?? '-'}</td>
                  {columns.map((c) => (
                    <td key={c} className={typeof r.stats[c] === 'string' ? 'left' : ''}>
                      {r.stats[c] ?? '-'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="muted small">
        {t.source}: {p.source}
      </p>
    </div>
  );
}

function Fact({ k, v }: { k: string; v: string }) {
  return (
    <div>
      <dt className="muted">{k}</dt>
      <dd>{v}</dd>
    </div>
  );
}
