import { NextResponse } from "next/server";
import { getCoins } from "@/lib/server/coins";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    return NextResponse.json({ coins: await getCoins() });
  } catch (e) {
    return NextResponse.json({ error: String(e) }, { status: 502 });
  }
}
