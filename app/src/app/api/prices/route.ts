import { NextResponse } from "next/server";
import { getPrices } from "@/lib/server/coingeckoPrices";

export const dynamic = "force-dynamic";

export async function GET() {
  const result = await getPrices();
  const headers = { "Cache-Control": "no-store" };
  return result ? NextResponse.json(result, { headers }) : NextResponse.json({ error: "Market prices unavailable" }, { status: 503, headers });
}
