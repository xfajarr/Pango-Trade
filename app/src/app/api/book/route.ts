import { NextResponse } from "next/server";
import { readEvents } from "@/lib/server/store";
import type { BookPosition } from "@/lib/types";

export const dynamic = "force-dynamic";

// Open positions with their terms, plus how much of each faders already took.
export async function GET() {
  const events = await readEvents();
  const now = Date.now();
  const closed = new Set(events.filter((e) => e.type === "close" || e.type === "settle").map((e) => e.id));
  const filled: Record<string, number> = {};
  for (const e of events) if (e.type === "fill" && e.ref && e.frac) filled[e.ref] = (filled[e.ref] ?? 0) + e.frac;
  const book: BookPosition[] = [];
  for (const e of events) {
    if (e.type !== "open" || closed.has(e.id) || !e.lev || !e.days) continue;
    if (!e.entry || !e.floor || !e.cap || !e.q || !e.expiry || e.expiry <= now) continue;
    if (e.side !== "long" && e.side !== "short") continue;
    book.push({
      id: e.id, wallet: e.wallet, asset: e.asset, side: e.side, lev: e.lev, days: e.days, collateral: e.collateral,
      entry: e.entry, floor: e.floor, cap: e.cap, q: e.q, opened: e.t, expiry: e.expiry, filled: Math.min(1, filled[e.id] ?? 0),
    });
  }
  return NextResponse.json({ book });
}
