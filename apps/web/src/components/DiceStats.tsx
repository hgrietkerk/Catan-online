const SUMS = [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12];
const ways = (n: number) => 6 - Math.abs(7 - n);

/** Staafdiagram: hoe vaak elk totaal gegooid is, met een streepje voor de verwachting. */
export function DiceStats({ rolls }: { rolls: number[] }) {
  const counts = SUMS.map((s) => rolls.filter((r) => r === s).length);
  const expected = SUMS.map((s) => (rolls.length * ways(s)) / 36);
  const max = Math.max(1, ...counts, ...expected);

  const W = 260;
  const H = 96;
  const pad = { top: 6, bottom: 18 };
  const slot = W / SUMS.length;
  const barW = slot * 0.56;
  const y = (v: number) => pad.top + (H - pad.top - pad.bottom) * (1 - v / max);
  const base = H - pad.bottom;

  return (
    <figure className="dice-stats">
      <figcaption>
        Dobbelworpen <span className="muted">({rolls.length})</span>
      </figcaption>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Verdeling van de dobbelworpen">
        <line x1={0} x2={W} y1={base} y2={base} className="axis" />
        {SUMS.map((s, i) => {
          const x = i * slot + (slot - barW) / 2;
          const top = y(counts[i]!);
          const h = base - top;
          const r = Math.min(4, h / 2, barW / 2);
          const label = `${s}: ${counts[i]}× gegooid, verwacht ${expected[i]!.toFixed(1)}`;
          return (
            <g key={s}>
              <title>{label}</title>
              {h > 0 && (
                <path
                  className="bar"
                  d={`M ${x} ${base} V ${top + r} Q ${x} ${top} ${x + r} ${top} H ${x + barW - r} Q ${x + barW} ${top} ${x + barW} ${top + r} V ${base} Z`}
                />
              )}
              {rolls.length > 0 && (
                <line
                  className="expected"
                  x1={x - 2}
                  x2={x + barW + 2}
                  y1={y(expected[i]!)}
                  y2={y(expected[i]!)}
                />
              )}
              <rect x={i * slot} y={0} width={slot} height={H} className="hit" />
              <text x={x + barW / 2} y={H - 4} className="tick">
                {s}
              </text>
            </g>
          );
        })}
      </svg>
      <div className="legend">
        <span>
          <i className="legend-bar" /> gegooid
        </span>
        <span>
          <i className="legend-expected" /> verwacht
        </span>
      </div>
    </figure>
  );
}
