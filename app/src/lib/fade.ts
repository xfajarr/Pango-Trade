import { YEAR_MS, payoutAt, spreadValue, volMarkup } from "./pricing";
import type { BookPosition } from "./types";

/**
 * Terms of taking `frac` of a position as a fader, priced now: the fader takes over the vault's
 * side at the spread's current value (same vol markup the vault charges), so fills are never stale.
 * premium = what you collect if the trader ends at the floor; stake = what you lock on top.
 */
export function fadeTerms(
  p: Pick<BookPosition, "side" | "q" | "floor" | "cap" | "days" | "expiry">,
  frac: number,
  S: number,
  vol: number,
  now: number,
) {
  const T = Math.max((p.expiry - now) / YEAR_MS, 0);
  const unit = T === 0 ? payoutAt(p.side, 1, p.floor, p.cap, S) : spreadValue(p.side, S, p.floor, p.cap, T, vol * volMarkup(p.days));
  const maxPayout = frac * p.q * Math.abs(p.cap - p.floor);
  const premium = Math.min(frac * p.q * unit, maxPayout);
  const per = frac > 0 ? premium / (frac * p.q) : 0; // trader payout per unit that eats your premium
  const line = p.side === "long" ? p.floor + per : p.floor - per;
  return { maxPayout, premium, stake: Math.max(0, maxPayout - premium), line };
}
