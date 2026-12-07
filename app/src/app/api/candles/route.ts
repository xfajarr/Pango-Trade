import { NextRequest, NextResponse } from "next/server";
import { getCandles } from "@/lib/server/prices";
import type { Asset } from "@/lib/pricing";

const GRANULARITIES = new Set([60, 300, 900, 3600, 21600, 86400]);

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const asset = sp.get("asset") as Asset | null;
  const granularity = Number(sp.get("g") ?? 900);
  const count = Math.min(Number(sp.get("n") ?? 120), 600);
  if (asset !== "SOL" && asset !== "BTC") return NextResponse.json({ error: "asset must be SOL or BTC" }, { status: 400 });
  if (!GRANULARITIES.has(granularity)) return NextResponse.json({ error: "unsupported granularity" }, { status: 400 });
  const to = Math.floor(Date.now() / 1000);
  try {
    const candles = await getCandles(asset, granularity, to - granularity * count, to);
    return NextResponse.json({ candles });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
