"use client";

import { createContext, useContext } from "react";
import type { Asset, Side } from "@/lib/pricing";
import type { BookPosition, Fill, HistoryItem, Position } from "@/lib/types";
import type { ChainPosition, OraclePrice } from "@/lib/chain";

export type Dollar = "pangoUsd" | "circleUsdc";
export const DOLLAR_LABEL: Record<Dollar, string> = { pangoUsd: "pangoUSD", circleUsdc: "USDC" };

/** Outcome of a wallet action: a message for the toast, and the tx when one landed. */
export type Result<T> = { ok: true; value: T; sig?: string } | { ok: false; error: string };

export interface VaultView {
  paused: boolean;
  volFresh: boolean;
  vol: Record<Asset, number>; // annualized, e.g. 0.6
  balance: number; // dollars held by the vault
  locked: number;
  /** Largest new reserve the vault accepts now, per side, under the 80% / 40% caps. */
  room: Record<Side, number>;
}

export interface ChainState {
  dollar: Dollar;
  setDollar: (d: Dollar) => void;
  vault: VaultView | null; // null: not initialized yet or still loading
  vaultLoaded: boolean;
  oracle: Partial<Record<Asset, OraclePrice>>;
  book: BookPosition[];
  all: ChainPosition[];
  claim: (fillId: string) => Promise<Result<number>>;
}

export interface PangoCtx {
  owner: string | null;
  demo: boolean;
  balance: number;
  positions: Position[];
  fills: Fill[];
  history: HistoryItem[];
  openPosition: (p: { asset: Asset; side: Side; lev: number; days: number; collateral: number }) => Promise<Result<Position>>;
  closePosition: (id: string) => Promise<Result<number>>;
  faucet: () => Promise<Result<string>>;
  positionValue: (p: Position) => number;
  fade: (p: BookPosition, frac: number) => Promise<Result<Fill>>;
  fillValue: (f: Fill) => number;
  /** Present when trading on-chain (the default); absent in `?demo=1` paper mode. */
  chain?: ChainState;
}

export const PangoContext = createContext<PangoCtx | null>(null);

export function usePango() {
  const v = useContext(PangoContext);
  if (!v) throw new Error("usePango outside PangoProvider");
  return v;
}
