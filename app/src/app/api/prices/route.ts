import { NextResponse } from "next/server";
import { getMarketQuotes } from "@/lib/server/marketQuotes";

export const dynamic = "force-dynamic";

export async function GET() {
  const result = await getMarketQuotes();
  const headers = { "Cache-Control": "no-store" };
  return result ? NextResponse.json(result, { headers }) : NextResponse.json({ error: "Market prices unavailable" }, { status: 503, headers });
}
