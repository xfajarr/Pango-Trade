import { PYTH_FEEDS } from "@pango/sdk";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const FEEDS: Record<string, string> = { SOL: PYTH_FEEDS.SolUsd.id, BTC: PYTH_FEEDS.BtcUsd.id, ETH: PYTH_FEEDS.EthUsd.id };

export async function GET(req: Request) {
  const key = process.env.PYTH_API_KEY;
  if (!key) return Response.json({ error: "Pyth stream unavailable" }, { status: 503 });
  const id = FEEDS[new URL(req.url).searchParams.get("asset") ?? ""];
  if (!id) return Response.json({ error: "Unknown asset" }, { status: 400 });
  const base = process.env.HERMES_URL ?? "https://hermes.pyth.network";
  const upstream = await fetch(`${base}/v2/updates/price/stream?ids[]=${id}&parsed=true&encoding=base64`, {
    headers: { authorization: `Bearer ${key}`, accept: "text/event-stream" },
    signal: req.signal,
    cache: "no-store",
  }).catch(() => null);
  if (!upstream?.ok || !upstream.body) return Response.json({ error: "Pyth stream unavailable" }, { status: 502 });
  const source = upstream.body;
  const body = new ReadableStream<Uint8Array>({
    async start(controller) {
      controller.enqueue(new TextEncoder().encode("retry: 1000\n\n"));
      const reader = source.getReader();
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          controller.enqueue(value);
        }
      } catch {
      } finally {
        controller.close();
      }
    },
    cancel() {
      void source.cancel();
    },
  });
  return new Response(body, {
    headers: {
      "content-type": "text/event-stream",
      "cache-control": "no-cache, no-transform",
      "x-accel-buffering": "no",
      connection: "keep-alive",
    },
  });
}
