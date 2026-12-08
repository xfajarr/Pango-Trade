"use client";

import { CountUp, useSpotlight } from "./motion";

interface Stat {
  node: React.ReactNode;
  label: string;
}

const STATS: Stat[] = [
  { node: <CountUp from={2} to={50} suffix={<em>x</em>} />, label: "Max leverage, on 15m rounds" },
  { node: <CountUp from={9} to={0} ms={1100} />, label: "Wick closeouts. The stake can still go to $0" },
  { node: <CountUp to={100} suffix={<em>%</em>} />, label: "Collateralized. No margin calls" },
  { node: <CountUp to={3} prefix="~" suffix={<em>x</em>} />, label: "Max profit on your collateral" },
  { node: <CountUp from={5} to={1} ms={1000} />, label: "Price check per trade, at expiry" },
  { node: <CountUp to={0.4} decimals={1} suffix={<em>%</em>} />, label: "Fee to open. No funding payments" },
  { node: <CountUp to={10} prefix="$" />, label: "Minimum to open a trade" },
  { node: <CountUp from={60} to={15} suffix={<em>m</em>} ms={1200} />, label: "Shortest round. Longest is a day" },
  { node: <CountUp to={2} />, label: "Markets today: SOL and BTC" },
];

// Brick wall on a 12-column grid: each row breaks at different columns, like the mortar lines of
// a wall. Every brick is laid out the same way (label on top, number at the bottom), so the eye
// reads the offsets between rows, not a jumble of positions.
const ROWS: { span: number; stat: number }[][] = [
  [{ span: 4, stat: 0 }, { span: 4, stat: 1 }, { span: 4, stat: 2 }],
  [{ span: 5, stat: 3 }, { span: 4, stat: 4 }, { span: 3, stat: 5 }],
  [{ span: 3, stat: 6 }, { span: 4, stat: 7 }, { span: 5, stat: 8 }],
];

/** One copy of the wall. The `hot` copy carries no content, only the lit mortar lines. */
function Bricks({ hot = false }: { hot?: boolean }) {
  return (
    <div className={`lp-bricks${hot ? " hot" : ""}`} aria-hidden={hot || undefined}>
      {ROWS.map((row, ri) => (
        <div className="row" key={ri}>
          {row.map((c, ci) => {
            const s = STATS[c.stat];
            return (
              <div key={ci} className="cell" style={{ gridColumn: `span ${c.span}` }}>
                {!hot && (
                  <>
                    <span>{s.label}</span>
                    <b>{s.node}</b>
                  </>
                )}
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );
}

/**
 * Stats on a brick-wall grid. The mortar lines near the pointer light up: a second, orange copy
 * of the same wall is masked to a soft circle that follows `--mx` / `--my`, so the glow always
 * sits exactly on the lines.
 */
export function StatGrid() {
  const ref = useSpotlight<HTMLDivElement>();
  return (
    <div className="lp-wall" ref={ref}>
      <div className="lp-wall-glow" aria-hidden="true" />
      <Bricks />
      <Bricks hot />
    </div>
  );
}
