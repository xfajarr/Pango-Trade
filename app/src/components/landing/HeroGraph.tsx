"use client";

import { Skel } from "@/components/Skel";
import { useMarket } from "@/state/market";
import { px } from "@/lib/format";

type Pt = [x: number, y: number, sharp?: boolean];

// A terraced price line on a 1000 x 300 canvas: plateaus joined by rounded steps, with one sharp
// wick spike before the marker. Corners are rounded here rather than drawn by hand.
const PTS: Pt[] = [
  [0, 206], [130, 206], [130, 262], [250, 262], [250, 150], [322, 150],
  [322, 150, true], [336, 34, true], [350, 208, true], [364, 150, true],
  [452, 150], [452, 62], [548, 62], [548, 92], [606, 92], [606, 172], [692, 172], [692, 198],
  [800, 198], [800, 172], [884, 172], [884, 206], [1000, 206],
];
const DOT: [number, number] = [410, 150]; // on the plateau right after the wick

function roundPath(pts: Pt[], r: number) {
  let d = `M${pts[0][0]} ${pts[0][1]}`;
  for (let i = 1; i < pts.length - 1; i++) {
    const [x, y, sharp] = pts[i];
    const [ax, ay] = pts[i - 1];
    const [bx, by] = pts[i + 1];
    const la = Math.hypot(x - ax, y - ay);
    const lb = Math.hypot(bx - x, by - y);
    if (sharp || !la || !lb) {
      d += ` L${x} ${y}`;
      continue;
    }
    const k = Math.min(r, la / 2, lb / 2);
    d += ` L${(x + ((ax - x) / la) * k).toFixed(1)} ${(y + ((ay - y) / la) * k).toFixed(1)} Q${x} ${y} ${(x + ((bx - x) / lb) * k).toFixed(1)} ${(y + ((by - y) / lb) * k).toFixed(1)}`;
  }
  const last = pts[pts.length - 1];
  return `${d} L${last[0]} ${last[1]}`;
}

const LINE = roundPath(PTS, 20);
const LEFT = `${(DOT[0] / 1000) * 100}%`;
const TOP = `${(DOT[1] / 300) * 100}%`;

/**
 * The hero's chart: a glowing, terraced price line sitting under the copy. It lives in the middle
 * of the page and fades out towards both sides; the marker carries a live SOL price tag.
 * Decorative, so hidden from assistive tech.
 */
export function HeroGraph() {
  const { assets } = useMarket();
  const sol = assets.SOL;
  return (
    <div className="lp-graph" aria-hidden="true">
      {/* outer box follows the scroll, inner box follows the pointer, so the two never fight */}
      <div className="in">
        <svg viewBox="0 0 1000 300" preserveAspectRatio="none">
          <defs>
            <linearGradient id="lpg-fill" x1="0" x2="0" y1="0" y2="1">
              <stop offset="0" stopColor="#ff6b13" stopOpacity="0.26" />
              <stop offset="0.85" stopColor="#ff6b13" stopOpacity="0" />
            </linearGradient>
          </defs>
          <path className="area" d={`${LINE} L1000 300 L0 300 Z`} fill="url(#lpg-fill)" />
          <path className="line glow" d={LINE} pathLength={1} />
          <path className="line" d={LINE} pathLength={1} />
        </svg>
        <span className="x v" style={{ left: LEFT, top: TOP }} />
        <span className="x h" style={{ left: LEFT, top: TOP }} />
        <span className="dot" style={{ left: LEFT, top: TOP }} />
        <span className="tip" style={{ left: LEFT, top: TOP }}>
          <small><i />SOL/USD · live</small>
          <b>Price: <span className="num">{sol.ready ? px("SOL", sol.price) : <Skel w={64} />}</span></b>
        </span>
      </div>
    </div>
  );
}
