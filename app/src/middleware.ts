import { NextResponse, type NextRequest } from "next/server";
import { getCloudflareContext } from "@opennextjs/cloudflare";

type Limiter = { limit(options: { key: string }): Promise<{ success: boolean }> };

const RULES: { prefix: string; binding: string; perMinute: number }[] = [
  { prefix: "/api/rpc", binding: "RPC_LIMIT", perMinute: 300 },
  { prefix: "/api/pyth/stream", binding: "STREAM_LIMIT", perMinute: 30 },
  { prefix: "/api/", binding: "API_LIMIT", perMinute: 120 },
];

const local = new Map<string, { start: number; count: number }>();

function localAllow(key: string, perMinute: number) {
  const now = Date.now();
  const hit = local.get(key);
  if (!hit || now - hit.start >= 60_000) {
    local.set(key, { start: now, count: 1 });
    if (local.size > 20_000) local.clear();
    return true;
  }
  return ++hit.count <= perMinute;
}

async function allow(key: string, binding: string, perMinute: number): Promise<[boolean, string]> {
  try {
    const { env } = await getCloudflareContext({ async: true });
    const limiter = (env as unknown as Record<string, Limiter | undefined>)[binding];
    if (limiter) return [(await limiter.limit({ key })).success, "binding"];
  } catch {
  }
  return [localAllow(key, perMinute), "memory"];
}

export async function middleware(req: NextRequest) {
  const path = req.nextUrl.pathname;
  const rule = RULES.find((r) => path.startsWith(r.prefix));
  if (!rule) return NextResponse.next();
  const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  const [ok, source] = await allow(`${rule.prefix}:${ip}`, rule.binding, rule.perMinute);
  if (ok) {
    const res = NextResponse.next();
    res.headers.set("x-ratelimit-source", source);
    return res;
  }
  return NextResponse.json({ error: "Too many requests" }, { status: 429, headers: { "retry-after": "60", "x-ratelimit-source": source } });
}

export const config = { matcher: "/api/:path*" };
