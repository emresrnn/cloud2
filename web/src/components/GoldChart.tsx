import { clock, gold } from '../lib/format';

/** Gold lead over time. Above the line: team 0 ahead. */
export function GoldChart({ points, names }: { points: { t: number; diff: number }[]; names: [string, string] }) {
  const W = 600;
  const H = 120;
  if (points.length < 2) return <div className="chart-empty muted">Gold graph appears after the first minutes.</div>;
  const maxT = points[points.length - 1].t || 1;
  const maxAbs = Math.max(1000, ...points.map((p) => Math.abs(p.diff)));
  const x = (t: number) => (t / maxT) * W;
  const y = (d: number) => H / 2 - (d / maxAbs) * (H / 2 - 6);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.t).toFixed(1)},${y(p.diff).toFixed(1)}`).join(' ');
  const area = `${line} L${x(maxT)},${H / 2} L0,${H / 2} Z`;
  const last = points[points.length - 1].diff;
  return (
    <figure className="chart">
      <figcaption>
        <span>Gold difference</span>
        <span className={last >= 0 ? 't0' : 't1'}>
          {last === 0 ? 'Even' : `${last > 0 ? names[0] : names[1]} +${gold(Math.abs(last))}`}
        </span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" role="img" aria-label="Gold difference over time">
        <defs>
          <clipPath id="above">
            <rect x="0" y="0" width={W} height={H / 2} />
          </clipPath>
          <clipPath id="below">
            <rect x="0" y={H / 2} width={W} height={H / 2} />
          </clipPath>
        </defs>
        <line x1="0" x2={W} y1={H / 2} y2={H / 2} className="chart-axis" />
        <path d={area} className="chart-area t0-fill" clipPath="url(#above)" />
        <path d={area} className="chart-area t1-fill" clipPath="url(#below)" />
        <path d={line} className="chart-line" vectorEffect="non-scaling-stroke" />
      </svg>
      <div className="chart-x muted">
        <span>0:00</span>
        <span>{clock(maxT)}</span>
      </div>
    </figure>
  );
}
