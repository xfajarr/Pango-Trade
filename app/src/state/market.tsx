"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { ASSETS, realizedVol, type Asset } from "@/lib/pricing";
import { MARKET_PRICE_REFRESH_MS, isFreshMarketPrice } from "@/lib/marketPrices";
import type { Candle, Coin, PriceSnapshot, PricesResponse } from "@/lib/types";

export interface AssetState {
  price: number;
  publishTime: number;
  open24: number;
  vol: number; // annualized realized vol (7d, hourly)
  ready: boolean;
}

interface MarketCtx {
  assets: Record<Asset, AssetState>;
  quotes: PricesResponse["prices"];
  now: number;
  coins: Coin[];
  /** CoinGecko market row for a perp asset (logo, 24h high/low, volume). */
  coin: (asset: Asset) => Coin | undefined;
  /** Best-known price at a past moment (1m candle open), or null. */
  priceAt: (asset: Asset, ms: number) => number | null;
}

const FALLBACK_VOL: Record<Asset, number> = { SOL: 0.7, BTC: 0.45, ETH: 0.6 };
const empty = (a: Asset): AssetState => ({ price: 0, publishTime: 0, open24: 0, vol: FALLBACK_VOL[a], ready: false });

function withQuote(base: AssetState, quote: PriceSnapshot | undefined, now: number): AssetState {
  return quote ? { ...base, ...quote, ready: isFreshMarketPrice(quote.publishTime, now), open24: base.open24 || quote.price } : base;
}

const Ctx = createContext<MarketCtx | null>(null);

export async function loadCandles(asset: Asset, g: number, n: number, signal?: AbortSignal): Promise<Candle[]> {
  const res = await fetch(`/api/candles?asset=${asset}&g=${g}&n=${n}`, { signal });
  if (!res.ok) throw new Error(`candles ${res.status}`);
  return ((await res.json()) as { candles: Candle[] }).candles;
}

export function MarketProvider({ children }: { children: React.ReactNode }) {
  const [history, setHistory] = useState<Record<Asset, AssetState>>({ SOL: empty("SOL"), BTC: empty("BTC"), ETH: empty("ETH") });
  const [quotes, setQuotes] = useState<PricesResponse["prices"]>({});
  const [now, setNow] = useState(() => Date.now());
  const minuteCandles = useRef<Record<Asset, Candle[]>>({ SOL: [], BTC: [], ETH: [] });
  const [coins, setCoins] = useState<Coin[]>([]);
  const assets = useMemo(
    () => ({ SOL: withQuote(history.SOL, quotes.SOL, now), BTC: withQuote(history.BTC, quotes.BTC, now), ETH: withQuote(history.ETH, quotes.ETH, now) }),
    [history, quotes, now],
  );

  // ticker coins + logos, every 60s
  useEffect(() => {
    const pull = async () => {
      try {
        const res = await fetch("/api/coins");
        if (res.ok) setCoins(((await res.json()) as { coins: Coin[] }).coins);
      } catch {
        /* keep last */
      }
    };
    pull();
    const id = setInterval(pull, 60e3);
    return () => clearInterval(id);
  }, []);
  const coin = useCallback((asset: Asset) => coins.find((c) => c.symbol === asset), [coins]);

  // Market snapshots every 30s; the upstream timestamp determines freshness
  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function pull() {
      try {
        const res = await fetch("/api/prices", { cache: "no-store", signal: controller.signal });
        if (res.ok) {
          const body = (await res.json()) as PricesResponse;
          if (!controller.signal.aborted) setQuotes((previous) => ({ ...previous, ...body.prices }));
        }
      } catch {
        // Keep the last quote; its timestamp controls freshness.
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(pull, MARKET_PRICE_REFRESH_MS);
      }
    }
    void pull();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  // realized vol + 24h open from hourly candles, every 10 min
  useEffect(() => {
    const pull = () =>
      ASSETS.forEach(async (a) => {
        try {
          const c = await loadCandles(a, 3600, 168);
          if (c.length < 24) return;
          const vol = realizedVol(c.map((x) => x.close), 3600e3);
          const open24 = c[c.length - 24].open;
          setHistory((prev) => ({ ...prev, [a]: { ...prev[a], vol: vol > 0.05 ? vol : FALLBACK_VOL[a], open24 } }));
        } catch {
          /* keep fallback */
        }
      });
    pull();
    const id = setInterval(pull, 10 * 60e3);
    return () => clearInterval(id);
  }, []);

  // 1m candles for round reference prices: refresh each minute, retry quickly after a failure
  useEffect(() => {
    const fetchedAt: Record<Asset, number> = { SOL: 0, BTC: 0, ETH: 0 };
    const pull = () =>
      ASSETS.forEach(async (a) => {
        if (Date.now() - fetchedAt[a] < 55e3) return;
        try {
          const cs = await loadCandles(a, 60, 300);
          minuteCandles.current[a] = cs;
          fetchedAt[a] = Date.now();
        } catch {
          /* retried on the next 5s tick */
        }
      });
    pull();
    const id = setInterval(pull, 5e3);
    return () => clearInterval(id);
  }, []);

  // 1s clock for countdowns
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const priceAt = useCallback((asset: Asset, ms: number) => {
    const t = Math.floor(ms / 1000) - (Math.floor(ms / 1000) % 60);
    // exact minute candle, else the nearest one within 5 minutes (exchange feeds can skip quiet minutes)
    let best: Candle | null = null;
    for (const c of minuteCandles.current[asset]) {
      const d = Math.abs(c.time - t);
      if (d <= 300 && (!best || d < Math.abs(best.time - t))) best = c;
    }
    return best ? (best.time === t ? best.open : best.time < t ? best.close : best.open) : null;
  }, []);

  return <Ctx.Provider value={{ assets, quotes, now, coins, coin, priceAt }}>{children}</Ctx.Provider>;
}

export function useMarket() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useMarket outside MarketProvider");
  return v;
}
