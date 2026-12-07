"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { realizedVol, type Asset } from "@/lib/pricing";
import type { Candle, Coin, PricesResponse } from "@/lib/types";

export interface AssetState {
  price: number;
  conf: number;
  publishTime: number;
  open24: number;
  vol: number; // annualized realized vol (7d, hourly)
  ready: boolean;
}

interface MarketCtx {
  assets: Record<Asset, AssetState>;
  source: PricesResponse["source"] | "offline";
  now: number;
  coins: Coin[];
  /** CoinGecko market row for a perp asset (logo, 24h high/low, volume). */
  coin: (asset: Asset) => Coin | undefined;
  /** Best-known price at a past moment (1m candle open), or null. */
  priceAt: (asset: Asset, ms: number) => number | null;
}

const FALLBACK_VOL: Record<Asset, number> = { SOL: 0.7, BTC: 0.45 };
const empty = (a: Asset): AssetState => ({ price: 0, conf: 0, publishTime: 0, open24: 0, vol: FALLBACK_VOL[a], ready: false });

const Ctx = createContext<MarketCtx | null>(null);

export async function loadCandles(asset: Asset, g: number, n: number): Promise<Candle[]> {
  const res = await fetch(`/api/candles?asset=${asset}&g=${g}&n=${n}`);
  if (!res.ok) throw new Error(`candles ${res.status}`);
  return ((await res.json()) as { candles: Candle[] }).candles;
}

export function MarketProvider({ children }: { children: React.ReactNode }) {
  const [assets, setAssets] = useState<Record<Asset, AssetState>>({ SOL: empty("SOL"), BTC: empty("BTC") });
  const [source, setSource] = useState<MarketCtx["source"]>("offline");
  const [now, setNow] = useState(() => Date.now());
  const minuteCandles = useRef<Record<Asset, Candle[]>>({ SOL: [], BTC: [] });
  const [coins, setCoins] = useState<Coin[]>([]);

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

  // live prices, every 2s
  useEffect(() => {
    let alive = true;
    const pull = async () => {
      try {
        const res = await fetch("/api/prices", { cache: "no-store" });
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as PricesResponse;
        if (!alive) return;
        setSource(body.source);
        setAssets((prev) => {
          const next = { ...prev };
          for (const a of ["SOL", "BTC"] as Asset[]) {
            const p = body.prices[a];
            if (p) next[a] = { ...prev[a], ...p, ready: true, open24: prev[a].open24 || p.price };
          }
          return next;
        });
      } catch {
        if (alive) setSource("offline");
      }
    };
    pull();
    const id = setInterval(pull, 2000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  // realized vol + 24h open from hourly candles, every 10 min
  useEffect(() => {
    const pull = () =>
      (["SOL", "BTC"] as Asset[]).forEach(async (a) => {
        try {
          const c = await loadCandles(a, 3600, 168);
          if (c.length < 24) return;
          const vol = realizedVol(c.map((x) => x.close), 3600e3);
          const open24 = c[c.length - 24].open;
          setAssets((prev) => ({ ...prev, [a]: { ...prev[a], vol: vol > 0.05 ? vol : FALLBACK_VOL[a], open24 } }));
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
    const fetchedAt: Record<Asset, number> = { SOL: 0, BTC: 0 };
    const pull = () =>
      (["SOL", "BTC"] as Asset[]).forEach(async (a) => {
        if (Date.now() - fetchedAt[a] < 55e3) return;
        try {
          const cs = await loadCandles(a, 60, 300);
          minuteCandles.current[a] = cs;
          fetchedAt[a] = Date.now();
          // if the live ticker is slow to answer, start from the latest 1m close so the page isn't stuck
          const lastBar = cs[cs.length - 1];
          if (lastBar)
            setAssets((prev) => (prev[a].ready ? prev : { ...prev, [a]: { ...prev[a], price: lastBar.close, publishTime: lastBar.time * 1000, open24: prev[a].open24 || lastBar.close, ready: true } }));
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

  return <Ctx.Provider value={{ assets, source, now, coins, coin, priceAt }}>{children}</Ctx.Provider>;
}

export function useMarket() {
  const v = useContext(Ctx);
  if (!v) throw new Error("useMarket outside MarketProvider");
  return v;
}
