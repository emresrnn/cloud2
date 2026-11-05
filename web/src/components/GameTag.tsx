import { GAMES, type GameId } from '@esp/shared';

export function GameTag({ game }: { game: GameId }) {
  const g = GAMES.find((x) => x.id === game)!;
  return (
    <span className={`gametag gametag-${game}`} title={g.name}>
      {g.short}
    </span>
  );
}

export function LiveBadge() {
  return <span className="live-badge">Live</span>;
}

export function TeamLogo({ src, code }: { src?: string; code: string }) {
  if (!src) return <span className="logo logo-empty" aria-hidden>{code.slice(0, 1)}</span>;
  return <img className="logo" src={src} alt="" loading="lazy" />;
}
