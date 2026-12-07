import "server-only";
import { MARKET_COIN_IDS, MARKET_PRICE_REFRESH_MS, MARKET_SYMBOLS } from "../marketPrices";
import type { PricesResponse } from "../types";

export function createCoinGeckoPrices({ request = fetch, now = Date.now, apiKey = process.env.COINGECKO_PRO_API_KEY }: { request?: typeof fetch; now?: () => number; apiKey?: string } = {}) {
  let prices: PricesResponse["prices"] = {};
  let nextRefreshAt = 0;
  let inflight: Promise<void> | undefined;
  async function refresh(key: string) {
    const url = new URL("https://pro-api.coingecko.com/api/v3/simple/price");
    url.search = new URLSearchParams({ ids: Object.values(MARKET_COIN_IDS).join(","), vs_currencies: "usd", include_last_updated_at: "true" }).toString();
    const response = await request(url, { headers: { accept: "application/json", "x-cg-pro-api-key": key }, cache: "no-store", signal: AbortSignal.timeout(4_000) });
    if (!response.ok) throw new Error(`CoinGecko returned ${response.status}`);
    const body: unknown = await response.json();
    if (typeof body !== "object" || !body || Array.isArray(body)) throw new Error("Invalid CoinGecko response");
    const rows = body as Record<string, { usd?: unknown; last_updated_at?: unknown } | null>;
    const next = { ...prices };
    for (const symbol of MARKET_SYMBOLS) {
      const row = rows[MARKET_COIN_IDS[symbol]];
      if (typeof row?.usd !== "number" || !Number.isFinite(row.usd) || row.usd <= 0) continue;
      if (typeof row.last_updated_at !== "number" || !Number.isSafeInteger(row.last_updated_at)) continue;
      const publishTime = row.last_updated_at * 1000;
      if (!Number.isSafeInteger(publishTime) || publishTime <= 0 || publishTime > now() + 5_000) continue;
      if (publishTime >= (next[symbol]?.publishTime ?? 0)) next[symbol] = { source: "coingecko", price: row.usd, publishTime };
    }
    prices = next;
  }
  return async (): Promise<PricesResponse | null> => {
    const key = apiKey?.trim();
    if (!key) return null;
    if (!inflight && now() >= nextRefreshAt) {
      inflight = refresh(key)
        .catch(() => {
          // Keep the last quotes with their original publication time.
        })
        .finally(() => {
          nextRefreshAt = now() + MARKET_PRICE_REFRESH_MS;
          inflight = undefined;
        });
    }
    await inflight;
    return Object.keys(prices).length ? { source: "coingecko", prices } : null;
  };
}

export const getPrices = createCoinGeckoPrices();
