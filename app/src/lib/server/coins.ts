import "server-only";
import type { Coin } from "../types";

// Ticker set: majors + Solana ecosystem. CoinGecko ids.
export const COIN_IDS = [
  "bitcoin", "solana", "ethereum", "hyperliquid", "jupiter-exchange-solana", "jito-governance-token", "pyth-network",
  "raydium", "bonk", "dogwifcoin", "render-token", "helium", "orca", "drift-protocol", "kamino", "wormhole",
  "popcat", "pudgy-penguins", "official-trump", "jito-staked-sol",
];

let cache: { at: number; coins: Coin[] } | null = null;

interface GeckoMarket {
  id: string;
  symbol: string;
  name: string;
  image: string;
  current_price: number;
  price_change_percentage_24h: number | null;
  high_24h: number | null;
  low_24h: number | null;
  total_volume: number | null;
  market_cap: number | null;
}

export async function getCoins(): Promise<Coin[]> {
  if (cache && Date.now() - cache.at < 60e3) return cache.coins;
  const pro = process.env.COINGECKO_PRO_API_KEY;
  const host = pro ? "https://pro-api.coingecko.com" : "https://api.coingecko.com";
  const url = `${host}/api/v3/coins/markets?vs_currency=usd&ids=${COIN_IDS.join(",")}&price_change_percentage=24h`;
  const headers: Record<string, string> = { accept: "application/json" };
  if (pro) headers["x-cg-pro-api-key"] = pro;
  else if (process.env.COINGECKO_API_KEY) headers["x-cg-demo-api-key"] = process.env.COINGECKO_API_KEY;
  const res = await fetch(url, { headers, cache: "no-store" });
  if (!res.ok) {
    if (cache) return cache.coins; // serve stale on rate limit
    throw new Error(`CoinGecko ${res.status}`);
  }
  const rows = (await res.json()) as GeckoMarket[];
  const order = new Map(COIN_IDS.map((id, i) => [id, i]));
  const coins: Coin[] = rows
    .map((r) => ({
      id: r.id,
      symbol: r.symbol.toUpperCase(),
      name: r.name,
      image: r.image.replace("/large/", "/small/"),
      price: r.current_price,
      change24h: (r.price_change_percentage_24h ?? 0) / 100,
      high24h: r.high_24h ?? r.current_price,
      low24h: r.low_24h ?? r.current_price,
      volume24h: r.total_volume ?? 0,
      marketCap: r.market_cap ?? 0,
    }))
    .sort((a, b) => (order.get(a.id) ?? 99) - (order.get(b.id) ?? 99));
  cache = { at: Date.now(), coins };
  return coins;
}
