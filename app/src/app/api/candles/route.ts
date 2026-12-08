import { NextRequest, NextResponse } from "next/server";
import { getCandles, isCandleGranularity } from "@/lib/server/prices";
import type { Asset } from "@/lib/pricing";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const asset = sp.get("asset") as Asset | null;
  const granularity = Number(sp.get("g") ?? 900);
  const n = Number(sp.get("n") ?? 120);
  if (asset !== "SOL" && asset !== "BTC" && asset !== "ETH") return NextResponse.json({ error: "asset must be SOL, BTC or ETH" }, { status: 400 });
  if (!isCandleGranularity(granularity)) return NextResponse.json({ error: "unsupported granularity" }, { status: 400 });
  if (!Number.isInteger(n) || n < 1) return NextResponse.json({ error: "invalid count" }, { status: 400 });
  const count = Math.min(n, 600);
  try {
    const candles = await getCandles(asset, granularity, count);
    return NextResponse.json({ candles }, { headers: { "Cache-Control": "public, max-age=5, s-maxage=10" } });
  } catch {
    return NextResponse.json({ error: "Candle history unavailable" }, { status: 502 });
  }
}
