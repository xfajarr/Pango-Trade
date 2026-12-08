"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useConnection } from "@solana/wallet-adapter-react";
import { simOracleAddress } from "@pango/sdk";
import { ASSETS, realizedVol, type Asset, type LiveAsset } from "@/lib/pricing";
import { parseSimOracle, type Tick } from "@/lib/ticks";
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
  simTicks: Tick[];
  now: number;
  coins: Coin[];
  /** CoinGecko market row for a perp asset (logo, 24h high/low, volume). */
  coin: (asset: Asset) => Coin | undefined;
  /** Best-known price at a past moment (1m candle open), or null. */
  priceAt: (asset: Asset, ms: number) => number | null;
}

const FALLBACK_VOL: Record<LiveAsset, number> = { SOL: 0.7, BTC: 0.45, ETH: 0.6 };
const SIM_POLL_MS = 2000;
const SIM_HISTORY = 3600;
const empty = (a: LiveAsset): AssetState => ({ price: 0, publishTime: 0, open24: 0, vol: FALLBACK_VOL[a], ready: false });

function withQuote(base: AssetState, quote: PriceSnapshot | undefined, now: number): AssetState {
  return quote ? { ...base, ...quote, ready: isFreshMarketPrice(quote.publishTime, now), open24: base.open24 || quote.price } : base;
}

const Ctx = createContext<MarketCtx | null>(null);

export async function loadCandles(asset: LiveAsset, g: number, n: number, signal?: AbortSignal): Promise<Candle[]> {
  const res = await fetch(`/api/candles?asset=${asset}&g=${g}&n=${n}`, { signal });
  if (!res.ok) throw new Error(`candles ${res.status}`);
  return ((await res.json()) as { candles: Candle[] }).candles;
}

export function MarketProvider({ children }: { children: React.ReactNode }) {
  const { connection } = useConnection();
  const [history, setHistory] = useState<Record<LiveAsset, AssetState>>({ SOL: empty("SOL"), BTC: empty("BTC"), ETH: empty("ETH") });
  const simSeen = useRef(new Map<number, number>());
  const [simTicks, setSimTicks] = useState<Tick[]>([]);
  const [quotes, setQuotes] = useState<PricesResponse["prices"]>({});
  const [now, setNow] = useState(() => Date.now());
  const minuteCandles = useRef<Record<LiveAsset, Candle[]>>({ SOL: [], BTC: [], ETH: [] });
  const [coins, setCoins] = useState<Coin[]>([]);
  const assets = useMemo<Record<Asset, AssetState>>(() => {
    const last = simTicks[simTicks.length - 1];
    const sim: AssetState = last
      ? { price: last.price, publishTime: last.time * 1000, open24: simTicks[0].price, vol: history.SOL.vol, ready: now - last.time * 1000 <= 55_000 }
      : { ...empty("SOL"), vol: history.SOL.vol };
    return {
      SOL: withQuote(history.SOL, quotes.SOL, now),
      BTC: withQuote(history.BTC, quotes.BTC, now),
      ETH: withQuote(history.ETH, quotes.ETH, now),
      SIM: sim,
    };
  }, [history, quotes, now, simTicks]);

  useEffect(() => {
    let alive = true;
    const key = simOracleAddress();
    const pull = async () => {
      try {
        const info = await connection.getAccountInfo(key, "confirmed");
        const ring = info && parseSimOracle(info.data);
        if (!ring || !alive) return;
        const seen = simSeen.current;
        for (const t of ring) seen.set(t.time, t.price);
        const times = [...seen.keys()].sort((a, b) => a - b);
        for (const t of times.slice(0, Math.max(0, times.length - SIM_HISTORY))) seen.delete(t);
        setSimTicks(times.slice(-SIM_HISTORY).map((time) => ({ time, price: seen.get(time)! })));
      } catch {
      }
    };
    void pull();
    const id = setInterval(pull, SIM_POLL_MS);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [connection]);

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
    const fetchedAt: Record<LiveAsset, number> = { SOL: 0, BTC: 0, ETH: 0 };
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
    if (asset === "SIM") return simSeen.current.get(Math.floor(ms / 1000)) ?? null;
    const t = Math.floor(ms / 1000) - (Math.floor(ms / 1000) % 60);
    // exact minute candle, else the nearest one within 5 minutes (exchange feeds can skip quiet minutes)
    let best: Candle | null = null;
    for (const c of minuteCandles.current[asset]) {
      const d = Math.abs(c.time - t);
      if (d <= 300 && (!best || d < Math.abs(best.time - t))) best = c;
    }
    return best ? (best.time === t ? best.open : best.time < t ? best.close : best.open) : null;
  }, []);

  return <Ctx.Provider value={{ assets, quotes, simTicks, now, coins, coin, priceAt }}>{children}</Ctx.Provider>;
}

export function useMarket() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useMarket outside MarketProvider");
  return v;
}
