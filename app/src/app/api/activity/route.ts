import { NextResponse } from "next/server";
import { readEvents } from "@/lib/server/store";
import type { Activity } from "@/lib/types";

export const dynamic = "force-dynamic";

const bucket = (lev: number) => (lev <= 5 ? 0 : lev <= 10 ? 1 : lev <= 20 ? 2 : lev <= 30 ? 3 : 4);

export async function GET() {
  const events = await readEvents();
  const closed = new Set(events.filter((e) => e.type === "close" || e.type === "settle").map((e) => e.id));
  const oi: Activity["oi"] = { SOL: [0, 0, 0, 0, 0], BTC: [0, 0, 0, 0, 0], ETH: [0, 0, 0, 0, 0], SIM: [0, 0, 0, 0, 0] };
  let openInterest = 0;
  for (const e of events) {
    if (e.type !== "open" || closed.has(e.id) || !e.lev) continue;
    oi[e.asset][bucket(e.lev)] += e.collateral;
    openInterest += e.collateral;
  }
  const dayAgo = Date.now() - 864e5;
  const recent = events.filter((e) => e.t >= dayAgo && (e.type === "open" || e.type === "bet"));
  const body: Activity = {
    feed: events.slice(-30).reverse(),
    oi,
    openInterest,
    volume24h: recent.reduce((a, e) => a + e.collateral, 0),
    traders24h: new Set(recent.map((e) => e.wallet)).size,
  };
  return NextResponse.json(body);
}
