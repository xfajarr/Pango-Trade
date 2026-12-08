import type { Asset, Side } from "./pricing";
import type { MarketSymbol } from "./marketPrices";

export interface PriceSnapshot {
  source: "coingecko" | "hyperliquid";
  price: number;
  publishTime: number; // UNIX milliseconds from the upstream feed
}

export interface PricesResponse {
  source: PriceSnapshot["source"] | "mixed";
  prices: Partial<Record<MarketSymbol, PriceSnapshot>>;
}

export interface Candle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface Coin {
  id: string;
  symbol: string;
  name: string;
  image: string;
  price: number;
  change24h: number; // fraction
  high24h: number;
  low24h: number;
  volume24h: number;
  marketCap: number;
}

export type TradeEventType = "open" | "close" | "settle" | "bet" | "resolve" | "fill";

export interface TradeEvent {
  key: string; // `${type}:${id}`, dedupe key
  type: TradeEventType;
  id: string; // position or bet id
  wallet: string;
  t: number;
  asset: Asset;
  side: Side | "up" | "down";
  lev?: number;
  days?: number;
  collateral: number;
  pnl?: number;
  wicked?: boolean;
  label?: string;
  // open: position terms, so peers can take the other side
  entry?: number;
  floor?: number;
  cap?: number;
  q?: number;
  expiry?: number;
  // fill: which position a fader took, and what share of it
  ref?: string;
  frac?: number;
}

/** An open position that a peer can take the other side of. */
export interface BookPosition {
  id: string;
  wallet: string;
  asset: Asset;
  side: Side;
  lev: number;
  days: number;
  collateral: number;
  entry: number;
  floor: number;
  cap: number;
  q: number;
  opened: number;
  expiry: number;
  filled: number; // share already taken by faders, 0..1
  sim?: boolean; // paper bot, not a real wallet
}

/** Your side of a position you faded. */
export interface Fill {
  id: string;
  posId: string;
  wallet: string;
  asset: Asset;
  side: Side; // the trader's side; you hold the opposite
  lev: number;
  days: number;
  frac: number;
  stake: number; // what you locked: your share of their max profit
  premium: number; // what you collect if they end at the floor
  line: number; // price past which you are in profit
  entry: number;
  floor: number;
  cap: number;
  q: number;
  opened: number;
  expiry: number;
  claimable?: boolean; // on-chain: position settled, fade not yet paid
}

export interface LeaderRow {
  wallet: string;
  pnl: number;
  roi: number;
  trades: number;
  winRate: number;
  avgLev: number;
  wicks: number;
}

export interface Activity {
  feed: TradeEvent[];
  oi: Record<Asset, number[]>; // collateral by leverage bucket [2, 3-4, 5-6, 7-8, 9-10]
  openInterest: number;
  volume24h: number;
  traders24h: number;
}

export interface Position {
  id: string; // on-chain: the position account address
  asset: Asset;
  side: Side;
  lev: number;
  days: number;
  collateral: number;
  entry: number;
  floor: number;
  cap: number;
  q: number;
  opened: number;
  expiry: number;
  settled?: boolean; // on-chain: waiting for the keeper once expired and false
}

export interface HistoryItem {
  id: string;
  t: number;
  kind: "perp" | "bet" | "fade";
  label: string;
  asset: Asset;
  side: Side | "up" | "down";
  lev?: number;
  days?: number;
  collateral: number;
  pnl: number;
  outcome: string;
  wicked?: boolean;
}
