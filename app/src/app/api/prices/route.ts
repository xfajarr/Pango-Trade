import { NextResponse } from "next/server";
import { getPrices } from "@/lib/server/prices";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json(await getPrices(), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
