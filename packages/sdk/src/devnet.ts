import { PublicKey } from '@solana/web3.js';
import { pangoProgramId } from './index.js';

export const MARKETS = ['SolUsd', 'BtcUsd', 'EthUsd'] as const;
export type Market = (typeof MARKETS)[number];
export const MARKET_SYMBOL: Record<Market, 'SOL' | 'BTC' | 'ETH'> = { SolUsd: 'SOL', BtcUsd: 'BTC', EthUsd: 'ETH' };

/** Pyth feed ids (hex, no 0x) and their shard-0 sponsored price accounts on devnet. */
export const PYTH_FEEDS: Record<Market, { id: string; account: PublicKey }> = {
  SolUsd: {
    id: 'ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d',
    account: new PublicKey('7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE'),
  },
  BtcUsd: {
    id: 'e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43',
    account: new PublicKey('4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo'),
  },
  EthUsd: {
    id: 'ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace',
    account: new PublicKey('42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC'),
  },
};

/** Dollar mints the program accepts, one vault each. Both use 6 decimals. */
export const MINTS = {
  pangoUsd: new PublicKey('FAwCjbkUKabtZeoEKo1LvUso7sU9ceehz4bd6TAhbvTE'),
  circleUsdc: new PublicKey('4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU'),
} as const;
export const USD_DECIMALS = 6;

/** Mirrors `DURATIONS` in programs/pango/src/spread/config.rs; the index is sent on-chain. */
export const DURATIONS = [
  { index: 0, label: '15m', seconds: 900, maxLeverage: 50 },
  { index: 1, label: '1h', seconds: 3_600, maxLeverage: 25 },
  { index: 2, label: '4h', seconds: 14_400, maxLeverage: 20 },
  { index: 3, label: '1d', seconds: 86_400, maxLeverage: 10 },
] as const;

export const CLOSE_CUTOFF_SECONDS = 60;
export const VOL_MAX_AGE_SECONDS = 1_800;
export const MIN_COLLATERAL = 10_000_000n;
export const MAX_COLLATERAL = 1_000_000_000n;

const seed = (s: string) => Buffer.from(s);
const u64 = (n: bigint | number) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(n));
  return b;
};

export const vaultAddress = (mint: PublicKey) =>
  PublicKey.findProgramAddressSync([seed('vault'), mint.toBuffer()], pangoProgramId)[0];
export const vaultTokenAddress = (vault: PublicKey) =>
  PublicKey.findProgramAddressSync([seed('vault_token'), vault.toBuffer()], pangoProgramId)[0];
export const positionAddress = (owner: PublicKey, nonce: bigint | number) =>
  PublicKey.findProgramAddressSync([seed('position'), owner.toBuffer(), u64(nonce)], pangoProgramId)[0];
export const fadeAddress = (position: PublicKey, fader: PublicKey, nonce: bigint | number) =>
  PublicKey.findProgramAddressSync([seed('fade'), position.toBuffer(), fader.toBuffer(), u64(nonce)], pangoProgramId)[0];

/** Anchor enum value for a market, e.g. `{ solUsd: {} }`. */
export const marketArg = (m: Market) => ({ [m[0].toLowerCase() + m.slice(1)]: {} }) as never;
/** Reads an Anchor enum object back into a market name. */
export const marketOf = (v: object): Market => {
  const k = Object.keys(v)[0];
  return (k[0].toUpperCase() + k.slice(1)) as Market;
};
