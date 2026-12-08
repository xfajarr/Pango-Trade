"use client";

// Trading state. On-chain against the devnet program by default (state/chain.tsx); `?demo=1` keeps
// the paper book: the same pricing math, held in localStorage.

import { useCallback, useEffect, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useMarket } from "./market";
import { DAY_MS, YEAR_MS, markValue, payoutAt, quote, spreadValue, type Asset, type Side, volMarkup } from "@/lib/pricing";
import { fadeTerms } from "@/lib/fade";
import type { BookPosition, Fill, HistoryItem, Position, TradeEvent } from "@/lib/types";
import { readPangoStorage } from "@/lib/storage";
import { DEMO_ADDRESS, isDemo } from "@/lib/demo";
import { PangoContext, type PangoCtx } from "./context";
import { ChainProvider } from "./chain";

export { usePango } from "./context";

type Report = Omit<TradeEvent, "key" | "t" | "wallet">;

export const START_BALANCE = 2500;
export const MIN_COLLATERAL = 10;
const SEED_VERSION = 3;

interface Saved {
  balance: number;
  positions: (Position & { worst?: number })[];
  fills: Fill[];
  history: HistoryItem[];
}

export { fadeTerms } from "@/lib/fade";

const uid = () => Math.random().toString(36).slice(2, 10);
const fresh = (): Saved => ({ balance: START_BALANCE, positions: [], fills: [], history: [] });

function load(key: string): Saved {
  try {
    const raw = readPangoStorage(localStorage, key);
    if (raw) {
      // Bets were retired: refund open stakes and pay out unclaimed wins, then drop them.
      const { bets = [], ...rest } = JSON.parse(raw) as Saved & { bets?: { status: string; cost: number; shares: number }[] };
      const owed = bets.reduce((a, b) => a + (b.status === "live" ? b.cost : b.status === "won" ? b.shares : 0), 0);
      const saved = { ...fresh(), ...rest };
      return { ...saved, balance: saved.balance + owed };
    }
  } catch {
    /* ignore */
  }
  return fresh();
}

export function PangoProvider({ children }: { children: React.ReactNode }) {
  const [demo] = useState(isDemo);
  return demo ? <PaperProvider>{children}</PaperProvider> : <ChainProvider>{children}</ChainProvider>;
}

type PaperOpen = (p: { asset: Asset; side: Side; lev: number; days: number; collateral: number }) => Position | string;
const ok = <T,>(value: T) => ({ ok: true as const, value });
const fail = (error: string) => ({ ok: false as const, error });

function PaperProvider({ children }: { children: React.ReactNode }) {
  const { publicKey } = useWallet();
  const demo = true;
  const owner = publicKey?.toBase58() ?? (demo ? DEMO_ADDRESS : null);
  const key = `v1:${owner ?? "guest"}`;
  const { assets, now } = useMarket();
  const [s, setS] = useState<Saved>(fresh);
  const [loadedKey, setLoadedKey] = useState<string | null>(null);

  // Send real trades to the activity log (leaderboard + live feed). Server dedupes by type:id.
  const report = useCallback(
    (e: Report) => {
      if (!owner || demo) return; // demo trades never reach the shared log
      fetch("/api/events", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ...e, wallet: owner }) }).catch(() => {});
    },
    [owner, demo],
  );

  useEffect(() => {
    setS(load(key));
    setLoadedKey(key);
  }, [key]);

  useEffect(() => {
    if (loadedKey !== key) return;
    try {
      localStorage.setItem(`pango:${key}`, JSON.stringify(s));
    } catch {
      /* ignore */
    }
  }, [s, key, loadedKey]);

  const positionValue = useCallback(
    (p: Position) => {
      const a = assets[p.asset];
      if (!a.ready) return p.collateral;
      return markValue(p.side, p.q, p.floor, p.cap, a.price, p.expiry - now, a.vol, volMarkup(p.days));
    },
    [assets, now],
  );

  // settlement loop: expired positions, settled fades, wick tracking
  useEffect(() => {
    if (loadedKey !== key) return;
    setS((prev) => {
      let changed = false;
      let balance = prev.balance;
      const history = [...prev.history];
      const positions: Saved["positions"] = [];
      for (const p of prev.positions) {
        const a = assets[p.asset];
        if (!a.ready) {
          positions.push(p);
          continue;
        }
        const worst = p.side === "long" ? Math.min(p.worst ?? a.price, a.price) : Math.max(p.worst ?? a.price, a.price);
        if (now >= p.expiry) {
          if (a.publishTime < p.expiry) {
            positions.push(p);
            continue;
          }
          const pay = payoutAt(p.side, p.q, p.floor, p.cap, a.price);
          const crossed = p.side === "long" ? worst < p.floor : worst > p.floor;
          const above = p.side === "long" ? a.price > p.floor : a.price < p.floor;
          balance += pay;
          report({ type: "settle", id: p.id, asset: p.asset, side: p.side, lev: p.lev, days: p.days, collateral: p.collateral, pnl: pay - p.collateral, wicked: crossed && above });
          history.unshift({
            id: p.id, t: now, kind: "perp", label: `${p.asset} ${p.side} ${p.lev}x`, asset: p.asset, side: p.side, lev: p.lev,
            days: p.days, collateral: p.collateral, pnl: pay - p.collateral, wicked: crossed && above,
            outcome: crossed && above ? "Wick past floor, recovered" : pay >= p.q * Math.abs(p.cap - p.floor) - 1e-9 ? "Hit cap" : pay === 0 ? "Settled past floor" : "Settled at expiry",
          });
          changed = true;
          continue;
        }
        if (worst !== p.worst) changed = true;
        positions.push({ ...p, worst });
      }
      const fills: Fill[] = [];
      for (const f of prev.fills) {
        const a = assets[f.asset];
        if (!a.ready || now < f.expiry || a.publishTime < f.expiry) {
          fills.push(f);
          continue;
        }
        const pay = f.frac * payoutAt(f.side, f.q, f.floor, f.cap, a.price);
        const back = f.stake + f.premium - pay;
        balance += back;
        history.unshift({
          id: f.id, t: now, kind: "fade", label: `Faded ${f.asset} ${f.side} ${f.lev}x`, asset: f.asset, side: f.side === "long" ? "short" : "long",
          lev: f.lev, days: f.days, collateral: f.stake, pnl: back - f.stake,
          outcome: pay <= 1e-9 ? "Trader lost, you kept it all" : back < f.stake ? "Trader won" : "Trader lost some",
        });
        changed = true;
      }
      return changed ? { ...prev, balance, positions, fills, history: history.slice(0, 200) } : prev;
    });
  }, [now, assets, key, loadedKey, report]);

  const openPaper: PaperOpen = ({ asset, side, lev, days, collateral }) => {
    const a = assets[asset];
    if (!a.ready) return "Waiting for a fresh market price";
    if (collateral < MIN_COLLATERAL) return `Minimum ${MIN_COLLATERAL} USDC`;
    if (collateral > s.balance) return "Not enough USDC";
    const q = quote(side, a.price, lev, days, collateral, a.vol);
    const t = Date.now();
    const pos: Position = { id: uid(), asset, side, lev, days, collateral, entry: a.price, floor: q.floor, cap: q.cap, q: q.q, opened: t, expiry: t + days * DAY_MS };
    setS((p) => ({ ...p, balance: p.balance - collateral, positions: [pos, ...p.positions] }));
    report({ type: "open", id: pos.id, asset, side, lev, days, collateral, entry: pos.entry, floor: pos.floor, cap: pos.cap, q: pos.q, expiry: pos.expiry });
    return pos;
  };

  const closePaper = (id: string) => {
    const p = s.positions.find((x) => x.id === id);
    if (!p || Date.now() >= p.expiry || !assets[p.asset].ready) return null;
    const v = positionValue(p);
    report({ type: "close", id: p.id, asset: p.asset, side: p.side, lev: p.lev, days: p.days, collateral: p.collateral, pnl: v - p.collateral });
    setS((prev) => ({
      ...prev,
      balance: prev.balance + v,
      positions: prev.positions.filter((x) => x.id !== id),
      history: [
        { id: p.id, t: Date.now(), kind: "perp", label: `${p.asset} ${p.side} ${p.lev}x`, asset: p.asset, side: p.side, lev: p.lev, days: p.days, collateral: p.collateral, pnl: v - p.collateral, outcome: "Closed early" },
        ...prev.history,
      ],
    }));
    return v;
  };

  const fadePaper = (p: BookPosition, frac: number): Fill | string => {
    if (p.wallet === owner) return "You can't fade your own position";
    if (!(frac > 0)) return "Enter an amount";
    if (frac > 1 - p.filled + 1e-9) return "Only part of this position is left";
    if (p.expiry - Date.now() < 60e3) return "Settles in under a minute";
    const a = assets[p.asset];
    if (!a.ready) return "Waiting for a fresh market price";
    const t = fadeTerms(p, frac, a.price, a.vol, Date.now());
    if (t.stake > s.balance) return "Not enough USDC";
    const f: Fill = {
      id: uid(), posId: p.id, wallet: p.wallet, asset: p.asset, side: p.side, lev: p.lev, days: p.days, frac,
      stake: t.stake, premium: t.premium, line: t.line, entry: p.entry, floor: p.floor, cap: p.cap, q: p.q, opened: Date.now(), expiry: p.expiry,
    };
    setS((x) => ({ ...x, balance: x.balance - t.stake, fills: [f, ...x.fills] }));
    if (!p.sim) report({ type: "fill", id: f.id, ref: p.id, frac, asset: p.asset, side: p.side === "long" ? "short" : "long", lev: p.lev, days: p.days, collateral: t.stake });
    return f;
  };

  /** Your side's fair value now: the escrow minus what the trader's spread is worth. */
  const fillValue = useCallback(
    (f: Fill) => {
      const a = assets[f.asset];
      if (!a.ready) return f.stake;
      const T = Math.max((f.expiry - now) / YEAR_MS, 0);
      const theirs = T === 0 ? payoutAt(f.side, f.q, f.floor, f.cap, a.price) : f.q * spreadValue(f.side, a.price, f.floor, f.cap, T, a.vol);
      return f.stake + f.premium - f.frac * theirs;
    },
    [assets, now],
  );

  const openPosition: PangoCtx["openPosition"] = async (p) => {
    const r = openPaper(p);
    return typeof r === "string" ? fail(r) : ok(r);
  };
  const closePosition: PangoCtx["closePosition"] = async (id) => {
    const v = closePaper(id);
    return v === null ? fail("Can't close this position now") : ok(v);
  };
  const fade: PangoCtx["fade"] = async (p, frac) => {
    const r = fadePaper(p, frac);
    return typeof r === "string" ? fail(r) : ok(r);
  };
  const faucet: PangoCtx["faucet"] = async () => {
    setS((p) => ({ ...p, balance: p.balance + 500 }));
    return ok("Added 500 paper USDC");
  };

  // Dev walkthroughs: give the demo wallet a few sample positions so the tables aren't empty.
  // Runs once per browser per SEED_VERSION (bump it to hand out a fresh set), or on any page with
  // ?seed=1. Skips a book that already has 3+ open positions.
  useEffect(() => {
    if (!demo || publicKey || loadedKey !== key || !assets.SOL.ready || !assets.BTC.ready) return;
    const flag = `demo-seeded:${SEED_VERSION}`;
    try {
      const forced = new URLSearchParams(window.location.search).has("seed");
      if (!forced && readPangoStorage(localStorage, flag)) return;
      localStorage.setItem(`pango:${flag}`, "1");
    } catch {
      return;
    }
    setS((p) => {
      if (p.positions.length >= 3) return p;
      const t = Date.now();
      const mk = (asset: Asset, side: Side, lev: number, days: number, collateral: number): Position => {
        const a = assets[asset];
        const q = quote(side, a.price, lev, days, collateral, a.vol);
        return { id: uid(), asset, side, lev, days, collateral, entry: a.price, floor: q.floor, cap: q.cap, q: q.q, opened: t, expiry: t + days * DAY_MS };
      };
      const ps = [mk("SOL", "long", 5, 1 / 24, 100), mk("SOL", "short", 5, 4 / 24, 250), mk("BTC", "long", 10, 1, 150)];
      return { ...p, balance: p.balance - ps.reduce((sum, x) => sum + x.collateral, 0), positions: [...ps, ...p.positions] };
    });
  }, [demo, publicKey, loadedKey, key, assets]);

  return (
    <PangoContext.Provider value={{ ...s, owner, demo, openPosition, closePosition, faucet, positionValue, fade, fillValue }}>
      {children}
    </PangoContext.Provider>
  );
}
