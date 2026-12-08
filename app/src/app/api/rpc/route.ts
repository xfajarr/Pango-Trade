import { pangoProgramId } from "@pango/sdk";

export const dynamic = "force-dynamic";

const UPSTREAM = process.env.SOLANA_RPC_URL || "https://api.devnet.solana.com";
const CACHE_MS = 2_000;
const WINDOW_MS = 60_000;
const PER_IP_PER_WINDOW = 600;
const MAX_BODY = 64 * 1024;

const CACHED = new Set([
  "getAccountInfo",
  "getMultipleAccounts",
  "getProgramAccounts",
  "getBalance",
  "getTokenAccountBalance",
  "getParsedTokenAccountsByOwner",
  "getTokenAccountsByOwner",
]);
const PASSTHROUGH = new Set([
  "getLatestBlockhash",
  "getBlockHeight",
  "getSlot",
  "getEpochInfo",
  "getMinimumBalanceForRentExemption",
  "getFeeForMessage",
  "getRecentPrioritizationFees",
  "getSignatureStatuses",
  "getTransaction",
  "isBlockhashValid",
  "simulateTransaction",
  "sendTransaction",
  "getGenesisHash",
  "getVersion",
  "getHealth",
]);

type RpcRequest = { jsonrpc: "2.0"; id: unknown; method: string; params?: unknown[] };

const cache = new Map<string, { at: number; body: Promise<unknown> }>();
const hits = new Map<string, { start: number; count: number }>();

function allowed(r: RpcRequest) {
  if (r.method === "getProgramAccounts") return r.params?.[0] === pangoProgramId.toBase58();
  return CACHED.has(r.method) || PASSTHROUGH.has(r.method);
}

async function upstream(r: RpcRequest) {
  const res = await fetch(UPSTREAM, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: r.method, params: r.params ?? [] }),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`upstream ${res.status}`);
  return (await res.json()) as { result?: unknown; error?: unknown };
}

async function answer(r: RpcRequest) {
  if (!r || typeof r.method !== "string" || !allowed(r)) {
    return { jsonrpc: "2.0", id: r?.id ?? null, error: { code: -32601, message: "Method not allowed" } };
  }
  let reply: Promise<unknown>;
  if (CACHED.has(r.method)) {
    const key = JSON.stringify([r.method, r.params ?? []]);
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) {
      reply = hit.body;
    } else {
      reply = upstream(r);
      cache.set(key, { at: Date.now(), body: reply });
      reply.catch(() => cache.delete(key));
      if (cache.size > 2_000) for (const [k, v] of cache) if (Date.now() - v.at > CACHE_MS) cache.delete(k);
    }
  } else {
    reply = upstream(r);
  }
  const body = (await reply) as { result?: unknown; error?: unknown };
  return { jsonrpc: "2.0", id: r.id, ...("error" in body && body.error ? { error: body.error } : { result: body.result }) };
}

function limited(ip: string, cost: number) {
  const now = Date.now();
  const h = hits.get(ip);
  if (!h || now - h.start > WINDOW_MS) {
    hits.set(ip, { start: now, count: cost });
    if (hits.size > 10_000) hits.clear();
    return false;
  }
  h.count += cost;
  return h.count > PER_IP_PER_WINDOW;
}

export async function POST(req: Request) {
  const text = await req.text();
  if (text.length > MAX_BODY) return Response.json({ error: "Request too large" }, { status: 413 });
  let payload: RpcRequest | RpcRequest[];
  try {
    payload = JSON.parse(text);
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  const batch = Array.isArray(payload) ? payload : [payload];
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (batch.length > 20 || limited(ip, batch.length)) return Response.json({ error: "Too many requests" }, { status: 429 });
  try {
    const out = await Promise.all(batch.map(answer));
    return Response.json(Array.isArray(payload) ? out : out[0]);
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32603, message: "Upstream RPC unavailable" } }, { status: 502 });
  }
}
