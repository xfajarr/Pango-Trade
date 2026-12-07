import { payoutAt, type Quote, type Side } from "@/lib/pricing";
import { signedUsd } from "@/lib/format";

const W = 340;
const H = 120;

/** P&L at expiry vs settlement price. */
export function Payoff({ q, side, collateral }: { q: Quote; side: Side; collateral: number }) {
  if (!(q.q > 0)) return <svg viewBox={`0 0 ${W} ${H}`} />;
  const pl = 6, pr = 6, pt = 14, pb = 18;
  const a = Math.min(q.floor, q.cap), b = Math.max(q.floor, q.cap), span = b - a;
  const x0 = Math.max(0, a - span * 0.35), x1 = b + span * 0.35;
  const pnl = (s: number) => payoutAt(side, q.q, q.floor, q.cap, s) - collateral;
  const yMax = q.maxProfit * 1.12, yMin = -collateral * 1.35;
  const X = (s: number) => pl + ((s - x0) / (x1 - x0)) * (W - pl - pr);
  const Y = (v: number) => pt + ((yMax - v) / (yMax - yMin)) * (H - pt - pb);
  const pts = [x0, a, b, x1].map((s) => [X(s), Y(pnl(s))]);
  const path = pts.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  const z = Y(0);
  const area = `${path}L${X(x1)},${z}L${X(x0)},${z}Z`;
  const long = side === "long";
  const mono = { fontFamily: "var(--font-mona), sans-serif", fontSize: 10 };
  return (
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Profit and loss at expiry">
      <defs>
        <clipPath id="pf-up"><rect x="0" y="0" width={W} height={z} /></clipPath>
        <clipPath id="pf-dn"><rect x="0" y={z} width={W} height={H - z} /></clipPath>
      </defs>
      <path d={area} fill="#34d399" fillOpacity={0.15} clipPath="url(#pf-up)" />
      <path d={area} fill="#f8607a" fillOpacity={0.15} clipPath="url(#pf-dn)" />
      <line x1={pl} x2={W - pr} y1={z} y2={z} stroke="#2e3138" />
      <path d={path} fill="none" stroke="#f6f7f9" strokeWidth={1.6} />
      <line x1={X(q.S)} x2={X(q.S)} y1={pt - 6} y2={H - pb} stroke="#a796d4" strokeDasharray="3 3" />
      <text x={X(q.S) + 4} y={pt} fill="#a796d4" style={mono}>now</text>
      <text x={X(q.floor)} y={H - 5} fill="#f8607a" textAnchor="middle" style={mono}>floor</text>
      <text x={X(q.cap)} y={H - 5} fill="#34d399" textAnchor="middle" style={mono}>cap</text>
      <text x={long ? W - pr : pl} y={Y(q.maxProfit) - 4} fill="#34d399" textAnchor={long ? "end" : "start"} style={mono}>{signedUsd(q.maxProfit, 0)}</text>
      <text x={long ? pl : W - pr} y={Y(-collateral) + 11} fill="#f8607a" textAnchor={long ? "start" : "end"} style={mono}>{signedUsd(-collateral, 0)}</text>
    </svg>
  );
}
