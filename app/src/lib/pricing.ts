// Pango position pricing: a fully collateralized call spread (long) or put spread (short).
// Floor = S0(1 - 1/L) for longs, S0(1 + 1/L) for shorts. Cap = S0(1 + k/L) / S0(1 - k/L).
// Payout at expiry = q * (clamp(S_T, floor, cap) - floor) for longs, mirrored for shorts.

export type Asset = "SOL" | "BTC" | "ETH" | "SIM";
export type LiveAsset = Exclude<Asset, "SIM">;
export const ASSETS: LiveAsset[] = ["SOL", "BTC", "ETH"];
export type Side = "long" | "short";

export const K_CAP = 3; // max profit is ~k times the premium
export const OPEN_FEE = 0.004; // 0.4% of collateral
export const VOL_MARKUP = 1.1; // vault prices with 10% extra vol (1 day and longer)
export const MAINT_MARGIN = 0.005; // typical perp maintenance margin, for the "perp liq" comparison

/** Extra vol the vault charges. Shorter positions get more: jumps matter more than the model assumes. */
export function volMarkup(days: number) {
  if (days <= 0.5 / 24) return 1.3;
  if (days <= 1 / 24) return 1.2;
  if (days < 1) return 1.15;
  return VOL_MARKUP;
}

/** Where a normal perp at the same leverage would be liquidated. */
export function perpLiq(side: Side, S: number, lev: number) {
  return side === "long" ? S * (1 - 1 / lev + MAINT_MARGIN) : S * (1 + 1 / lev - MAINT_MARGIN);
}
export const CLOSE_SPREAD = 0.01; // early close buyback discount
export const YEAR_MS = 365 * 864e5;
export const DAY_MS = 864e5;

export function ncdf(x: number): number {
  if (x === Infinity) return 1;
  if (x === -Infinity) return 0;
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const d = 0.3989423 * Math.exp((-x * x) / 2);
  const p = d * t * (0.3193815 + t * (-0.3565638 + t * (1.781478 + t * (-1.821256 + t * 1.330274))));
  return x > 0 ? 1 - p : p;
}

export function bsCall(S: number, K: number, T: number, v: number): number {
  if (K <= 0) return S;
  if (T <= 0) return Math.max(S - K, 0);
  const sq = v * Math.sqrt(T);
  const d1 = (Math.log(S / K) + 0.5 * v * v * T) / sq;
  return S * ncdf(d1) - K * ncdf(d1 - sq);
}

export const bsPut = (S: number, K: number, T: number, v: number) => bsCall(S, K, T, v) - S + K;

export function spreadValue(side: Side, S: number, floor: number, cap: number, T: number, v: number) {
  return side === "long" ? bsCall(S, floor, T, v) - bsCall(S, cap, T, v) : bsPut(S, floor, T, v) - bsPut(S, cap, T, v);
}

export function levels(side: Side, S: number, lev: number) {
  const floor = side === "long" ? S * (1 - 1 / lev) : S * (1 + 1 / lev);
  const cap = side === "long" ? S * (1 + K_CAP / lev) : S * Math.max(1 - K_CAP / lev, 0.1);
  return { floor, cap };
}

export interface Quote {
  S: number;
  floor: number;
  cap: number;
  q: number;
  fee: number;
  exposure: number;
  maxProfit: number;
  maxPayout: number;
  breakeven: number;
  unit: number;
}

export function quote(side: Side, S: number, lev: number, days: number, collateral: number, vol: number): Quote {
  const { floor, cap } = levels(side, S, lev);
  const unit = spreadValue(side, S, floor, cap, days / 365, vol * volMarkup(days));
  const fee = collateral * OPEN_FEE;
  const q = collateral > 0 ? (collateral - fee) / unit : 0;
  const maxPayout = q * Math.abs(cap - floor);
  const breakeven = q > 0 ? (side === "long" ? floor + collateral / q : floor - collateral / q) : S;
  return { S, floor, cap, q, fee, exposure: q * S, maxProfit: maxPayout - collateral, maxPayout, breakeven, unit };
}

/** Payout at expiry for a settled position. */
export function payoutAt(side: Side, q: number, floor: number, cap: number, S: number) {
  return side === "long"
    ? q * (Math.min(Math.max(S, floor), cap) - floor)
    : q * (floor - Math.max(Math.min(S, floor), cap));
}

/** What the vault pays to buy the position back now. */
export function markValue(side: Side, q: number, floor: number, cap: number, S: number, msLeft: number, vol: number, markup = VOL_MARKUP) {
  const T = Math.max(msLeft / YEAR_MS, 0);
  if (T === 0) return payoutAt(side, q, floor, cap, S);
  return spreadValue(side, S, floor, cap, T, vol * markup) * q * (1 - CLOSE_SPREAD);
}

/** Probability the price ends above ref at expiry (lognormal, zero drift). */
export function probAbove(S: number, ref: number, msLeft: number, vol: number) {
  const T = Math.max(msLeft / YEAR_MS, 1e-9);
  const p = ncdf(Math.log(S / ref) / (vol * Math.sqrt(T)));
  return Math.min(0.98, Math.max(0.02, p));
}

/** Annualized realized vol from closes sampled every `stepMs`. */
export function realizedVol(closes: number[], stepMs: number) {
  if (closes.length < 3) return 0;
  const r: number[] = [];
  for (let i = 1; i < closes.length; i++) r.push(Math.log(closes[i] / closes[i - 1]));
  const mean = r.reduce((a, b) => a + b, 0) / r.length;
  const varc = r.reduce((a, b) => a + (b - mean) ** 2, 0) / (r.length - 1);
  return Math.sqrt(varc * (YEAR_MS / stepMs));
}
