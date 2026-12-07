import "server-only";
import { MARKET_PRICE_REFRESH_MS, MARKET_SYMBOLS, isFreshMarketPrice, type MarketSymbol } from "../marketPrices";
import { midpointFromLevels } from "../hyperliquidBbo";
import type { PriceSnapshot, PricesResponse } from "../types";
import { getPrices as getAnalystPrices } from "./coingeckoPrices";

async function fetchHyperliquidMid(symbol: MarketSymbol): Promise<PriceSnapshot | null> {
  const res = await fetch("https://api.hyperliquid.xyz/info", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "l2Book", coin: symbol }),
    cache: "no-store",
    signal: AbortSignal.timeout(4_000),
  });
  if (!res.ok) return null;
  const body = (await res.json()) as { coin?: unknown; time?: unknown; levels?: unknown } | null;
  if (body?.coin !== symbol || typeof body.time !== "number" || !Number.isSafeInteger(body.time) || !isFreshMarketPrice(body.time, Date.now()) || !Array.isArray(body.levels)) return null;
  const [bids, asks] = body.levels;
  if (!Array.isArray(bids) || !Array.isArray(asks)) return null;
  const price = midpointFromLevels(bids[0], asks[0]);
  return price === null ? null : { price, publishTime: body.time, source: "hyperliquid" };
}

let cached: PricesResponse["prices"] = {};
let nextRefreshAt = 0;
let pending: Promise<void> | undefined;

async function refresh() {
  const analyst = (await getAnalystPrices())?.prices;
  const now = Date.now();
  const entries = await Promise.all(
    MARKET_SYMBOLS.map(async (symbol) => {
      const preferred = analyst?.[symbol];
      if (preferred && isFreshMarketPrice(preferred.publishTime, now)) return [symbol, preferred] as const;
      const fallback = await fetchHyperliquidMid(symbol).catch(() => null);
      if (fallback) return [symbol, fallback] as const;
      const old = cached[symbol];
      return [symbol, preferred && (!old || preferred.publishTime > old.publishTime) ? preferred : old] as const;
    }),
  );
  cached = Object.fromEntries(entries.filter(([, quote]) => quote !== undefined));
}

export async function getMarketQuotes(): Promise<PricesResponse | null> {
  if (!pending && Date.now() >= nextRefreshAt) {
    pending = refresh()
      .catch(() => {
        // Keep the last quotes; the analyst call itself already fails soft.
      })
      .finally(() => {
        nextRefreshAt = Date.now() + MARKET_PRICE_REFRESH_MS;
        pending = undefined;
      });
  }
  await pending;
  const first = Object.values(cached)[0];
  if (!first) return null;
  return { source: Object.values(cached).every((q) => q?.source === first.source) ? first.source : "mixed", prices: cached };
}
