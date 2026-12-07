import { isDuration, MAX_LEV } from "@/lib/durations";
import { NextRequest, NextResponse } from "next/server";
import { appendEvent } from "@/lib/server/store";
import type { TradeEvent, TradeEventType } from "@/lib/types";

const TYPES: TradeEventType[] = ["open", "close", "settle", "bet", "resolve", "fill"];
const SIDES = ["long", "short", "up", "down"];
const BASE58 = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const finite = (n: unknown, max = 1e7) => typeof n === "number" && Number.isFinite(n) && Math.abs(n) <= max;

export async function POST(req: NextRequest) {
  let b: Partial<TradeEvent>;
  try {
    b = (await req.json()) as Partial<TradeEvent>;
  } catch {
    return NextResponse.json({ error: "invalid json" }, { status: 400 });
  }
  const ok =
    TYPES.includes(b.type as TradeEventType) &&
    typeof b.id === "string" && b.id.length <= 32 &&
    typeof b.wallet === "string" && BASE58.test(b.wallet) &&
    (b.asset === "SOL" || b.asset === "BTC") &&
    SIDES.includes(String(b.side)) &&
    finite(b.collateral, 1e6) && (b.collateral as number) > 0 &&
    (b.pnl === undefined || finite(b.pnl)) &&
    (b.lev === undefined || (finite(b.lev, MAX_LEV) && (b.lev as number) >= 2)) &&
    (b.days === undefined || isDuration(b.days)) &&
    [b.entry, b.floor, b.cap, b.q, b.expiry].every((n) => n === undefined || (finite(n, 1e14) && (n as number) > 0)) &&
    (b.ref === undefined || (typeof b.ref === "string" && b.ref.length <= 32)) &&
    (b.frac === undefined || (finite(b.frac, 1) && (b.frac as number) > 0));
  if (!ok) return NextResponse.json({ error: "invalid event" }, { status: 400 });

  const e: TradeEvent = {
    key: `${b.type}:${b.id}`,
    type: b.type!,
    id: b.id!,
    wallet: b.wallet!,
    t: Date.now(),
    asset: b.asset!,
    side: b.side!,
    lev: b.lev,
    days: b.days,
    collateral: b.collateral!,
    pnl: b.pnl,
    wicked: b.wicked === true ? true : undefined,
    label: typeof b.label === "string" ? b.label.slice(0, 80) : undefined,
    entry: b.entry, floor: b.floor, cap: b.cap, q: b.q, expiry: b.expiry,
    ref: b.ref, frac: b.frac,
  };
  const added = await appendEvent(e);
  return NextResponse.json({ ok: true, added });
}
