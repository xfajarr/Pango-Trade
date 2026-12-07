import { NextRequest, NextResponse } from "next/server";
import { readEvents } from "@/lib/server/store";
import type { LeaderRow } from "@/lib/types";

export const dynamic = "force-dynamic";

const PERIOD_MS: Record<string, number> = { w: 7 * 864e5, m: 30 * 864e5, a: Infinity };

export async function GET(req: NextRequest) {
  const period = req.nextUrl.searchParams.get("period") ?? "w";
  const since = Number.isFinite(PERIOD_MS[period]) ? Date.now() - PERIOD_MS[period] : 0;
  const done = (await readEvents()).filter((e) => (e.type === "close" || e.type === "settle" || e.type === "resolve") && e.t >= since);

  const by = new Map<string, { pnl: number; staked: number; trades: number; wins: number; lev: number; levN: number; wicks: number }>();
  for (const e of done) {
    const r = by.get(e.wallet) ?? { pnl: 0, staked: 0, trades: 0, wins: 0, lev: 0, levN: 0, wicks: 0 };
    r.pnl += e.pnl ?? 0;
    r.staked += e.collateral;
    r.trades += 1;
    if ((e.pnl ?? 0) > 0) r.wins += 1;
    if (e.lev) { r.lev += e.lev; r.levN += 1; }
    if (e.wicked) r.wicks += 1;
    by.set(e.wallet, r);
  }
  const rows: LeaderRow[] = [...by.entries()].map(([wallet, r]) => ({
    wallet,
    pnl: r.pnl,
    roi: r.staked ? r.pnl / r.staked : 0,
    trades: r.trades,
    winRate: r.trades ? r.wins / r.trades : 0,
    avgLev: r.levN ? r.lev / r.levN : 0,
    wicks: r.wicks,
  }));
  return NextResponse.json({ rows });
}
