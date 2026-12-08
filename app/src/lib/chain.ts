// Pure helpers for the devnet program: decoding, unit conversion and error messages.
import { BN } from "@coral-xyz/anchor";
import { DURATIONS, MARKET_SYMBOL, marketOf, type Market } from "@pango/sdk";
import type { Asset, Side } from "./pricing";
import type { LeaderRow } from "./types";

export const MARKET_OF: Record<Asset, Market> = { SOL: "SolUsd", BTC: "BtcUsd", ETH: "EthUsd" };
export const ASSET_OF = (m: Market): Asset => MARKET_SYMBOL[m];
export const MARKET_INDEX: Record<Asset, number> = { SOL: 0, BTC: 1, ETH: 2 };

export const explorerTx = (sig: string) => `https://explorer.solana.com/tx/${sig}?cluster=devnet`;

/** Wallet units (6 decimals) <-> dollars. */
export const toUsd = (v: BN | bigint | number) => Number(v.toString()) / 1e6;
export const usdBn = (usd: number) => new BN(Math.floor(usd * 1e6).toString());

export function randomU64(): bigint {
  const b = new Uint32Array(2);
  crypto.getRandomValues(b);
  return (BigInt(b[0]) << BigInt(32)) | BigInt(b[1]);
}

export interface OraclePrice {
  price: number;
  publishTime: number; // unix seconds
}

/** Reads a Pyth PriceUpdateV2 account: price in USD and its publish time. */
export function parsePriceUpdate(data: Uint8Array): OraclePrice | null {
  const view = new DataView(data.buffer, data.byteOffset, data.byteLength);
  let off = 8 + 32;
  off += data[off] === 0 ? 2 : 1; // Partial carries num_signatures, Full does not
  off += 32;
  if (data.length < off + 36) return null;
  const price = Number(view.getBigInt64(off, true));
  const expo = view.getInt32(off + 16, true);
  const publishTime = Number(view.getBigInt64(off + 20, true));
  return price > 0 ? { price: price * 10 ** expo, publishTime } : null;
}

export const durationIndex = (days: number) => DURATIONS.findIndex((d) => Math.abs(d.seconds / 86400 - days) < 1e-9);
export const daysOf = (index: number) => (DURATIONS[index]?.seconds ?? 86400) / 86400;
export const sideOf = (v: object): Side => (Object.keys(v)[0] === "long" ? "long" : "short");
export const sideArg = (s: Side) => (s === "long" ? { long: {} } : { short: {} });

/** Decoded on-chain position with plain numbers. */
export interface ChainPosition {
  address: string;
  owner: string;
  nonce: string;
  asset: Asset;
  side: Side;
  lev: number;
  days: number;
  collateral: number;
  entry: number;
  floor: number;
  cap: number;
  q: number;
  reserve: number;
  opened: number; // ms
  expiry: number; // ms
  settled: boolean;
  settlementPrice: number;
  payout: number;
  closedEarly: boolean;
  filledBps: number;
}

// Anchor's decoded account; typed loosely because BN fields arrive as objects.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export function decodePosition(address: string, a: any): ChainPosition {
  const days = daysOf(a.durationIndex);
  const expiry = Number(a.expiry.toString()) * 1000;
  return {
    address,
    owner: a.owner.toBase58(),
    nonce: a.nonce.toString(),
    asset: ASSET_OF(marketOf(a.market)),
    side: sideOf(a.side),
    lev: a.leverage,
    days,
    collateral: toUsd(a.collateral),
    entry: toUsd(a.entryPrice),
    floor: toUsd(a.floor),
    cap: toUsd(a.cap),
    q: Number(a.quantityNanos.toString()) / 1e9,
    reserve: toUsd(a.reserve),
    opened: expiry - days * 864e5,
    expiry,
    settled: a.settled,
    settlementPrice: toUsd(a.settlementPrice),
    payout: toUsd(a.payout),
    closedEarly: a.closedEarly,
    filledBps: a.filledBps,
  };
}

/** Leaderboard rows from settled on-chain positions. */
export function leaderRows(positions: ChainPosition[], since: number): LeaderRow[] {
  const by = new Map<string, ChainPosition[]>();
  for (const p of positions) {
    if (!p.settled || p.expiry < since) continue;
    by.set(p.owner, [...(by.get(p.owner) ?? []), p]);
  }
  return [...by].map(([wallet, ps]) => {
    const pnl = ps.reduce((a, p) => a + p.payout - p.collateral, 0);
    const staked = ps.reduce((a, p) => a + p.collateral, 0);
    return {
      wallet,
      pnl,
      roi: staked > 0 ? pnl / staked : 0,
      trades: ps.length,
      winRate: ps.filter((p) => p.payout > p.collateral).length / ps.length,
      avgLev: ps.reduce((a, p) => a + p.lev, 0) / ps.length,
      wicks: 0,
    };
  });
}

const PROGRAM_ERRORS: Record<number, string> = {
  6000: "The price account doesn't match this market.",
  6001: "The oracle price isn't fully verified.",
  6002: "The oracle price is more than 60s old. Try again in a few seconds.",
  6003: "The oracle price is ahead of the chain clock. Try again.",
  6004: "The oracle returned an invalid price.",
  6005: "The oracle price is too uncertain right now. Try again shortly.",
  6006: "The oracle price can't be used.",
  6007: "This position has an invalid expiry.",
  6008: "This position hasn't reached expiry yet.",
  6009: "The expiry price isn't available yet.",
  6100: "Only the program authority can do that.",
  6101: "This dollar isn't supported.",
  6102: "Enter an amount above zero.",
  6103: "The vault can't release funds that back open positions.",
  6200: "New positions are paused.",
  6201: "Pricing is paused until the volatility update lands. Try again in a minute.",
  6202: "Volatility is out of range.",
  6203: "That size, leverage or length isn't supported.",
  6204: "The price moved. Review the new quote and try again.",
  6205: "The vault is at capacity for this side. Try a smaller amount.",
  6206: "This position has already settled.",
  6207: "Position accounting check failed.",
  6208: "Only the owner can close this position.",
  6209: "Too close to expiry. It settles at the expiry price.",
  6300: "That share is no longer available.",
  6301: "You can't fade your own position.",
  6302: "The price moved past your stake limit. Try again.",
  6303: "This position hasn't settled yet.",
  6304: "Already claimed.",
};

/** Turns wallet, RPC and program errors into one plain sentence. */
export function errorMessage(e: unknown, logs: string[] = []): string {
  const text = [e instanceof Error ? e.message : String(e), ...logs].join("\n");
  const anchor = /Error Number: (\d+)/.exec(text);
  const hex = /custom program error: 0x([0-9a-f]+)/i.exec(text);
  const code = anchor ? Number(anchor[1]) : hex ? parseInt(hex[1], 16) : null;
  if (code !== null && PROGRAM_ERRORS[code]) return PROGRAM_ERRORS[code];
  if (/insufficient funds|0x1\b/i.test(text)) return "Not enough dollars in your wallet.";
  if (/no record of a prior credit|insufficient lamports/i.test(text)) return "You need a little devnet SOL for fees. Use the faucet.";
  if (/reject|declined|cancel/i.test(text)) return "Cancelled in your wallet.";
  if (/blockhash|expired/i.test(text)) return "The network was slow. Try again.";
  return "Transaction failed. Try again.";
}
