import type { HistoryItem } from "./types";

export function userStats(history: HistoryItem[], sinceMs = 0) {
  const h = history.filter((x) => x.t >= sinceMs);
  const pnl = h.reduce((a, x) => a + x.pnl, 0);
  const staked = h.reduce((a, x) => a + x.collateral, 0);
  const wins = h.filter((x) => x.pnl > 0).length;
  const perps = h.filter((x) => x.kind === "perp");
  return {
    trades: h.length,
    pnl,
    roi: staked ? pnl / staked : 0,
    winRate: h.length ? wins / h.length : 0,
    avgLev: perps.length ? perps.reduce((a, x) => a + (x.lev ?? 0), 0) / perps.length : 0,
    wicks: h.filter((x) => x.wicked).length,
    best: perps.reduce<HistoryItem | null>((b, x) => (!b || x.pnl > b.pnl ? x : b), null),
  };
}
