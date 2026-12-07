// Paper bots for the fade book: a steady trickle of seeded positions so there is always
// something to take the other side of on devnet. Every bot row is labelled "Paper" in the UI.

import { DURATIONS } from "./durations";
import { DAY_MS, quote, type Asset, type Side } from "./pricing";
import type { BookPosition } from "./types";

const SLOT = 4 * 60e3;
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
const LEVS = [2, 3, 5, 8, 10, 15, 20, 25, 30, 50];
const DUR_W = [0.45, 0.35, 0.15, 0.05]; // 15M, 1H, 4H, 1D

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const cache = new Map<string, BookPosition>();

export function simBook(
  now: number,
  live: Record<Asset, { price: number; vol: number; ready: boolean }>,
  priceAt: (a: Asset, ms: number) => number | null,
): BookPosition[] {
  if (!live.SOL.ready || !live.BTC.ready) return [];
  const out: BookPosition[] = [];
  const cur = Math.floor(now / SLOT);
  for (let k = cur; k > cur - DAY_MS / SLOT; k--) {
    const r = rng(k * 7919);
    if (r() > 0.3) continue;
    const id = `sim${k.toString(36)}`;
    let p = cache.get(id);
    if (!p) {
      let x = r(), di = 0;
      while (di < DUR_W.length - 1 && x > DUR_W[di]) x -= DUR_W[di++];
      const d = DURATIONS[di];
      const opened = k * SLOT + Math.floor(r() * SLOT);
      const expiry = opened + d.days * DAY_MS;
      if (expiry <= now) continue;
      const asset: Asset = r() < 0.65 ? "SOL" : "BTC";
      const side: Side = r() < 0.55 ? "long" : "short";
      const levs = LEVS.filter((l) => l <= d.maxLev);
      const lev = levs[Math.floor(r() * levs.length)];
      const collateral = Math.max(10, Math.round((15 * Math.exp(r() * 4.5)) / 5) * 5);
      const noise = (r() - 0.5) * 0.01; // always drawn, so the seeded sequence never shifts
      const known = priceAt(asset, opened);
      const entry = known ?? live[asset].price * (1 + noise);
      const q = quote(side, entry, lev, d.days, collateral, live[asset].vol);
      const wallet = Array.from({ length: 44 }, () => B58[Math.floor(r() * B58.length)]).join("");
      p = {
        id, wallet, asset, side, lev, days: d.days, collateral, entry, floor: q.floor, cap: q.cap, q: q.q,
        opened, expiry, filled: r() < 0.5 ? 0 : Math.round(r() * 12) / 20, sim: true,
      };
      // keep terms stable once we know the real open price (or it is too old to look up)
      if (known || now - opened > 4.5 * 3600e3) cache.set(id, p);
    }
    if (p.expiry > now) out.push(p);
  }
  return out;
}
