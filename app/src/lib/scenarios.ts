// Scripted one-day price paths for the Demo replay. Paths are written in "floor units":
// u = 0 is the entry price, u = -1 is the floor (and the perp's liquidation level), u = +3 is the cap,
// so each scenario means the same thing at any leverage: price = S0 × (1 + u / L).

export interface Scenario {
  id: string;
  title: string;
  blurb: string;
  expect: string;
  keys: [number, number][]; // [time 0..1, u]
}

export const SCENARIOS: Scenario[] = [
  {
    id: "recover",
    title: "Wick, then recovery",
    blurb: "Price dips through the floor mid-day, then rallies into the close.",
    expect: "The perp is liquidated at the wick. Pango stays open and settles in profit.",
    keys: [[0, 0], [0.1, 0.12], [0.22, -0.25], [0.34, -0.7], [0.43, -1.2], [0.48, -1.05], [0.56, -0.55], [0.68, -0.05], [0.8, 0.3], [0.9, 0.5], [1, 0.62]],
  },
  {
    id: "down",
    title: "Wick, no recovery",
    blurb: "Price breaks the floor and stays under it until expiry.",
    expect: "Both lose the $100 they put in. Nobody loses more than that.",
    keys: [[0, 0], [0.12, -0.15], [0.26, -0.55], [0.42, -1.22], [0.55, -1.18], [0.7, -1.32], [0.85, -1.22], [1, -1.25]],
  },
  {
    id: "rally",
    title: "Rally past the cap",
    blurb: "Price climbs hard all day and keeps going.",
    expect: "The perp keeps the whole upside. Pango’s profit stops at the cap, about 3× what you put in.",
    keys: [[0, 0], [0.15, 0.35], [0.3, 0.9], [0.45, 1.6], [0.6, 2.2], [0.75, 3.0], [0.9, 3.5], [1, 3.8]],
  },
];

function interp(keys: [number, number][], t: number) {
  if (t <= keys[0][0]) return keys[0][1];
  for (let i = 1; i < keys.length; i++) {
    const [t1, u1] = keys[i];
    const [t0, u0] = keys[i - 1];
    if (t <= t1) {
      const f = (t - t0) / (t1 - t0);
      const s = f * f * (3 - 2 * f); // smoothstep between keys
      return u0 + (u1 - u0) * s;
    }
  }
  return keys[keys.length - 1][1];
}

/** Path value at time t (0..1), with a small deterministic wiggle so it reads like a market. Exact at t = 0 and t = 1. */
export function pathAt(sc: Scenario, t: number) {
  const tt = Math.min(1, Math.max(0, t));
  const fade = Math.sin(Math.PI * tt); // no wiggle at open and expiry
  const wiggle = (0.06 * Math.sin(tt * 97) + 0.035 * Math.sin(tt * 233 + 1.3)) * fade;
  return interp(sc.keys, tt) + wiggle;
}

export const BARS = 96; // 15-minute bars in one day

export interface UBar {
  i: number;
  o: number;
  h: number;
  l: number;
  c: number;
}

/** 15-minute OHLC bars in floor units. */
export function scenarioBars(sc: Scenario): UBar[] {
  const out: UBar[] = [];
  for (let i = 0; i < BARS; i++) {
    const t0 = i / BARS;
    const t1 = (i + 1) / BARS;
    let h = -Infinity;
    let l = Infinity;
    for (let k = 0; k <= 6; k++) {
      const v = pathAt(sc, t0 + ((t1 - t0) * k) / 6);
      h = Math.max(h, v);
      l = Math.min(l, v);
    }
    out.push({ i, o: pathAt(sc, t0), c: pathAt(sc, t1), h: h + 0.015, l: l - 0.015 });
  }
  return out;
}

/** First time (0..1) the path crosses a level, scanning forward from `from`. */
export function firstCross(sc: Scenario, level: number, dir: "down" | "up", from = 0) {
  const steps = 2000;
  for (let k = Math.ceil(from * steps) + 1; k <= steps; k++) {
    const a = pathAt(sc, (k - 1) / steps);
    const b = pathAt(sc, k / steps);
    if (dir === "down" ? a > level && b <= level : a < level && b >= level) return k / steps;
  }
  return null;
}
