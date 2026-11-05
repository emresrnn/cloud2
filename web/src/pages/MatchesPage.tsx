import { useSearchParams } from 'react-router-dom';
import { GAMES, isGameId, type GameId, type MatchSummary } from '@esp/shared';
import { MatchRow } from '../components/MatchRow';
import { t } from '../lib/strings';
import { useFetch } from '../lib/useFetch';

export function MatchesPage() {
  const [params] = useSearchParams();
  const raw = params.get('game') ?? '';
  const game: GameId | null = isGameId(raw) ? raw : null;
  const { data, error, loading, reload } = useFetch<{ matches: MatchSummary[]; failed: GameId[] }>(
    `/api/matches${game ? `?game=${game}` : ''}`,
    15_000,
  );

  const all = data?.matches ?? [];
  const live = all.filter((m) => m.status === 'live').sort(byStart);
  const upcoming = all.filter((m) => m.status === 'upcoming').sort(byStart).slice(0, 30);
  const results = all.filter((m) => m.status === 'finished').sort((a, b) => byStart(b, a)).slice(0, 30);

  return (
    <div className="matches">
      <h1 className="page-title">{game ? GAMES.find((g) => g.id === game)!.name : 'Matches'}</h1>
      {error && !data && (
        <p className="notice">
          {t.loadError} <button className="linkbtn" onClick={() => void reload()}>{t.retry}</button>
        </p>
      )}
      {data && data.failed.length > 0 && (
        <p className="notice">
          No data from: {data.failed.map((g) => GAMES.find((x) => x.id === g)!.short).join(', ')}
        </p>
      )}
      {loading && !data ? (
        <p className="muted">Loading…</p>
      ) : (
        <>
          <Section title={t.live} items={live} empty={t.noLive} showGame={!game} count />
          <Section title={t.upcoming} items={upcoming} empty={t.noUpcoming} showGame={!game} />
          <Section title={t.results} items={results} empty={t.noResults} showGame={!game} />
        </>
      )}
    </div>
  );
}

function Section({ title, items, empty, showGame, count }: { title: string; items: MatchSummary[]; empty: string; showGame: boolean; count?: boolean }) {
  return (
    <section className="msection">
      <h2>
        {title}
        {count && items.length > 0 && <span className="count">{items.length}</span>}
      </h2>
      {items.length ? (
        <div className="mlist">
          {items.map((m) => (
            <MatchRow key={`${m.game}/${m.id}`} m={m} showGame={showGame} />
          ))}
        </div>
      ) : (
        <p className="muted empty">{empty}</p>
      )}
    </section>
  );
}

const byStart = (a: MatchSummary, b: MatchSummary) => a.startTime.localeCompare(b.startTime);
