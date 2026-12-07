export const MARKET_COIN_IDS = { BTC: "bitcoin", ETH: "ethereum", SOL: "solana" } as const;
export type MarketSymbol = keyof typeof MARKET_COIN_IDS;
export const MARKET_SYMBOLS = Object.keys(MARKET_COIN_IDS) as MarketSymbol[];
export const MARKET_PRICE_REFRESH_MS = 30_000;
export const MARKET_SOURCE_LABELS = { coingecko: "CoinGecko", hyperliquid: "Hyperliquid Mid" } as const;
export function isFreshMarketPrice(publishTime: number, now: number) {
  const age = now - publishTime;
  return publishTime > 0 && age >= -5_000 && age <= 90_000;
}
