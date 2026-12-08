"use client";

// On-chain trading against the devnet program. Reads the vault, positions, fades and Pyth prices by
// polling, and sends open / close / fade / claim. Every transaction is simulated first so a program
// error becomes a plain message without a wallet prompt.

import { useCallback, useEffect, useMemo, useState } from "react";
import { AnchorProvider, BN, type Wallet } from "@coral-xyz/anchor";
import { useAnchorWallet, useConnection, useWallet } from "@solana/wallet-adapter-react";
import {
  ComputeBudgetProgram,
  PublicKey,
  SystemProgram,
  TransactionMessage,
  VersionedTransaction,
  type TransactionInstruction,
} from "@solana/web3.js";
import { TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from "@solana/spl-token";
import {
  MINTS,
  PYTH_FEEDS,
  VOL_MAX_AGE_SECONDS,
  createPangoProgram,
  fadeAddress,
  marketArg,
  positionAddress,
  vaultAddress,
  vaultTokenAddress,
} from "@pango/sdk";
import { useMarket } from "./market";
import { PangoContext, type ChainState, type Dollar, type PangoCtx, type VaultView } from "./context";
import { ASSETS, YEAR_MS, markValue, payoutAt, quote, spreadValue, volMarkup, type Asset } from "@/lib/pricing";
import {
  MARKET_OF,
  decodePosition,
  durationIndex,
  errorMessage,
  parsePriceUpdate,
  randomU64,
  sideArg,
  toUsd,
  usdBn,
  type ChainPosition,
  type OraclePrice,
} from "@/lib/chain";
import { fadeTerms } from "@/lib/fade";
import type { BookPosition, Fill, HistoryItem, Position } from "@/lib/types";

const READ_ONLY: Wallet = {
  publicKey: PublicKey.default,
  signTransaction: async (t) => t,
  signAllTransactions: async (t) => t,
} as Wallet;
const ORACLE_MAX_AGE_S = 55; // the program accepts 60s; leave room for the transaction to land
const fail = (error: string) => ({ ok: false as const, error });

interface FadeRow {
  address: string;
  position: string;
  fader: string;
  shareBps: number;
  stake: number;
  premium: number;
  claimed: boolean;
  payout: number;
}

function loadDollar(): Dollar {
  try {
    return localStorage.getItem("pango:dollar") === "circleUsdc" ? "circleUsdc" : "pangoUsd";
  } catch {
    return "pangoUsd";
  }
}

export function ChainProvider({ children }: { children: React.ReactNode }) {
  const { connection } = useConnection();
  const { publicKey, sendTransaction } = useWallet();
  const anchorWallet = useAnchorWallet();
  const { assets, now } = useMarket();
  const owner = publicKey?.toBase58() ?? null;

  const program = useMemo(
    () => createPangoProgram(new AnchorProvider(connection, anchorWallet ?? READ_ONLY, { commitment: "confirmed" })),
    [connection, anchorWallet],
  );

  const [dollar, setDollarState] = useState<Dollar>(loadDollar);
  const setDollar = (d: Dollar) => {
    setDollarState(d);
    try {
      localStorage.setItem("pango:dollar", d);
    } catch {
      /* ignore */
    }
  };
  const mint = MINTS[dollar];
  const vaultKey = useMemo(() => vaultAddress(mint), [mint]);

  const [oracle, setOracle] = useState<Partial<Record<Asset, OraclePrice>>>({});
  const [vault, setVault] = useState<VaultView | null>(null);
  const [vaultLoaded, setVaultLoaded] = useState(false);
  const [all, setAll] = useState<ChainPosition[]>([]);
  const [fades, setFades] = useState<FadeRow[]>([]);
  const [balance, setBalance] = useState(0);
  const [tick, setTick] = useState(0);
  const refresh = useCallback(() => setTick((t) => t + 1), []);

  // Pyth sponsored accounts publish about every 20s; read them every 5s.
  useEffect(() => {
    let alive = true;
    const pull = async () => {
      try {
        const infos = await connection.getMultipleAccountsInfo(ASSETS.map((a) => PYTH_FEEDS[MARKET_OF[a]].account), "confirmed");
        const next: Partial<Record<Asset, OraclePrice>> = {};
        infos.forEach((info, i) => {
          const p = info && parsePriceUpdate(info.data);
          if (p) next[ASSETS[i]] = p;
        });
        if (alive) setOracle(next);
      } catch {
        /* keep last; freshness is checked per use */
      }
    };
    void pull();
    const id = setInterval(pull, 5e3);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [connection]);

  // Vault, every position and fade in it, and the wallet's balance: every 10s and after each tx.
  useEffect(() => {
    let alive = true;
    const pull = async () => {
      try {
        const v = await program.account.vault.fetchNullable(vaultKey);
        let view: VaultView | null = null;
        if (v) {
          const bal = await connection
            .getTokenAccountBalance(vaultTokenAddress(vaultKey), "confirmed")
            .then((r) => Number(r.value.amount) / 1e6)
            .catch(() => 0);
          const locked = toUsd(v.totalLocked);
          const sideLocked = v.sideLocked.map(toUsd);
          const volAt = Number(v.volUpdatedAt.toString());
          view = {
            paused: v.paused,
            volFresh: volAt > 0 && Date.now() / 1000 - volAt <= VOL_MAX_AGE_SECONDS - 30,
            vol: { SOL: v.volBps[0] / 1e4, BTC: v.volBps[1] / 1e4, ETH: v.volBps[2] / 1e4 },
            balance: bal,
            locked,
            // Collateral joins the vault too, so these are conservative.
            room: { long: Math.max(0, Math.min(bal * 0.8 - locked, bal * 0.4 - sideLocked[0])), short: Math.max(0, Math.min(bal * 0.8 - locked, bal * 0.4 - sideLocked[1])) },
          };
        }
        const [ps, fs] = await Promise.all([
          program.account.position.all([{ memcmp: { offset: 8 + 32, bytes: vaultKey.toBase58() } }]),
          program.account.fade.all(),
        ]);
        const positions = ps.map((p) => decodePosition(p.publicKey.toBase58(), p.account));
        const inVault = new Set(positions.map((p) => p.address));
        const fadeRows: FadeRow[] = fs
          .filter((f) => inVault.has(f.account.position.toBase58()))
          .map((f) => ({
            address: f.publicKey.toBase58(),
            position: f.account.position.toBase58(),
            fader: f.account.fader.toBase58(),
            shareBps: f.account.shareBps,
            stake: toUsd(f.account.stake),
            premium: toUsd(f.account.premium),
            claimed: f.account.claimed,
            payout: toUsd(f.account.payout),
          }));
        let mine = 0;
        if (publicKey) {
          mine = await connection
            .getTokenAccountBalance(getAssociatedTokenAddressSync(mint, publicKey), "confirmed")
            .then((r) => Number(r.value.amount) / 1e6)
            .catch(() => 0);
        }
        if (!alive) return;
        setVault(view);
        setVaultLoaded(true);
        setAll(positions);
        setFades(fadeRows);
        setBalance(mine);
      } catch {
        if (alive) setVaultLoaded(true);
      }
    };
    void pull();
    const id = setInterval(pull, 10e3);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [program, connection, vaultKey, mint, publicKey, tick]);

  /** Oracle price when fresh, else the display feed, else null. */
  const spot = useCallback(
    (a: Asset, strict = false) => {
      const o = oracle[a];
      if (o && Date.now() / 1000 - o.publishTime <= ORACLE_MAX_AGE_S) return o.price;
      return strict ? null : assets[a].ready ? assets[a].price : null;
    },
    [oracle, assets],
  );
  const volOf = useCallback((a: Asset) => vault?.vol[a] || assets[a].vol, [vault, assets]);

  /** Simulates, then asks the wallet to sign and send. Returns the signature or a plain error. */
  const send = useCallback(
    async (ixs: TransactionInstruction[]): Promise<{ sig: string } | { error: string }> => {
      if (!publicKey) return { error: "Connect a wallet first." };
      try {
        const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash("confirmed");
        const message = new TransactionMessage({
          payerKey: publicKey,
          recentBlockhash: blockhash,
          instructions: [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 }), ComputeBudgetProgram.setComputeUnitPrice({ microLamports: 20_000 }), ...ixs],
        }).compileToV0Message();
        const tx = new VersionedTransaction(message);
        const sim = await connection.simulateTransaction(tx, { sigVerify: false, commitment: "confirmed" });
        if (sim.value.err) return { error: errorMessage(JSON.stringify(sim.value.err), sim.value.logs ?? []) };
        const sig = await sendTransaction(tx, connection, { skipPreflight: true });
        const res = await connection.confirmTransaction({ signature: sig, blockhash, lastValidBlockHeight }, "confirmed");
        if (res.value.err) {
          const t = await connection.getTransaction(sig, { commitment: "confirmed", maxSupportedTransactionVersion: 0 }).catch(() => null);
          return { error: errorMessage(JSON.stringify(res.value.err), t?.meta?.logMessages ?? []) };
        }
        return { sig };
      } catch (e) {
        return { error: errorMessage(e) };
      } finally {
        refresh();
      }
    },
    [publicKey, connection, sendTransaction, refresh],
  );

  const byAddress = useMemo(() => new Map(all.map((p) => [p.address, p])), [all]);

  const positions = useMemo<Position[]>(
    () => all.filter((p) => p.owner === owner && !p.settled).sort((a, b) => b.opened - a.opened).map((p) => ({ ...p, id: p.address })),
    [all, owner],
  );

  const fills = useMemo<Fill[]>(
    () =>
      fades
        .filter((f) => f.fader === owner && !f.claimed)
        .flatMap((f) => {
          const p = byAddress.get(f.position);
          if (!p) return [];
          const frac = f.shareBps / 1e4;
          const per = frac > 0 && p.q > 0 ? f.premium / (frac * p.q) : 0;
          return [{
            id: f.address, posId: p.address, wallet: p.owner, asset: p.asset, side: p.side, lev: p.lev, days: p.days, frac,
            stake: f.stake, premium: f.premium, line: p.side === "long" ? p.floor + per : p.floor - per,
            entry: p.entry, floor: p.floor, cap: p.cap, q: p.q, opened: p.opened, expiry: p.expiry, claimable: p.settled,
          }];
        }),
    [fades, owner, byAddress],
  );

  const history = useMemo<HistoryItem[]>(() => {
    const mine: HistoryItem[] = all
      .filter((p) => p.owner === owner && p.settled)
      .map((p) => ({
        id: p.address, t: p.expiry, kind: "perp", label: `${p.asset} ${p.side} ${p.lev}x`, asset: p.asset, side: p.side, lev: p.lev,
        days: p.days, collateral: p.collateral, pnl: p.payout - p.collateral,
        outcome: p.closedEarly ? "Closed early" : p.payout === 0 ? "Settled past floor" : p.payout >= p.reserve - 1e-6 ? "Hit cap" : "Settled at expiry",
      }));
    const faded: HistoryItem[] = fades
      .filter((f) => f.fader === owner && f.claimed)
      .flatMap((f) => {
        const p = byAddress.get(f.position);
        if (!p) return [];
        return [{
          id: f.address, t: p.expiry, kind: "fade" as const, label: `Faded ${p.asset} ${p.side} ${p.lev}x`, asset: p.asset,
          side: p.side === "long" ? ("short" as const) : ("long" as const), lev: p.lev, days: p.days, collateral: f.stake, pnl: f.payout - f.stake,
          outcome: f.payout >= f.stake + f.premium - 1e-6 ? "Trader lost, you kept it all" : f.payout < f.stake ? "Trader won" : "Trader lost some",
        }];
      });
    return [...mine, ...faded].sort((a, b) => b.t - a.t);
  }, [all, fades, owner, byAddress]);

  const book = useMemo<BookPosition[]>(
    () =>
      all
        .filter((p) => !p.settled && p.owner !== owner)
        .map((p) => ({ ...p, id: p.address, wallet: p.owner, filled: p.filledBps / 1e4 })),
    [all, owner],
  );

  const positionValue = useCallback(
    (p: Position) => {
      const c = byAddress.get(p.id);
      if (c?.settled) return c.payout;
      const S = spot(p.asset);
      if (S === null) return p.collateral;
      if (now >= p.expiry) return payoutAt(p.side, p.q, p.floor, p.cap, S);
      return markValue(p.side, p.q, p.floor, p.cap, S, p.expiry - now, volOf(p.asset), volMarkup(p.days));
    },
    [byAddress, spot, volOf, now],
  );

  const fillValue = useCallback(
    (f: Fill) => {
      const p = byAddress.get(f.posId);
      if (p?.settled) return f.frac * (p.reserve - p.payout);
      const S = spot(f.asset);
      if (S === null) return f.stake;
      const T = Math.max((f.expiry - now) / YEAR_MS, 0);
      const theirs = T === 0 ? payoutAt(f.side, f.q, f.floor, f.cap, S) : f.q * spreadValue(f.side, S, f.floor, f.cap, T, volOf(f.asset));
      return f.stake + f.premium - f.frac * theirs;
    },
    [byAddress, spot, volOf, now],
  );

  const vaultAccounts = () => ({ mint, vault: vaultKey, vaultToken: vaultTokenAddress(vaultKey), tokenProgram: TOKEN_PROGRAM_ID });

  const openPosition: PangoCtx["openPosition"] = async ({ asset, side, lev, days, collateral }) => {
    if (!publicKey) return fail("Connect a wallet first.");
    if (!vault) return fail("The vault isn't ready yet.");
    if (vault.paused) return fail("New positions are paused.");
    if (!vault.volFresh) return fail("Pricing is paused until the volatility update lands. Try again in a minute.");
    const S = spot(asset, true);
    if (S === null) return fail("Waiting for a fresh oracle price.");
    const index = durationIndex(days);
    if (index < 0) return fail("That length isn't supported.");
    if (collateral > balance) return fail("Not enough dollars in your wallet.");
    const q = quote(side, S, lev, days, collateral, vault.vol[asset]);
    if (q.maxPayout > vault.room[side]) return fail("The vault is at capacity for this side. Try a smaller amount.");
    const nonce = randomU64();
    const market = MARKET_OF[asset];
    const ownerToken = getAssociatedTokenAddressSync(mint, publicKey);
    const position = positionAddress(publicKey, nonce);
    const ix = await program.methods
      .openPosition({
        nonce: new BN(nonce.toString()),
        market: marketArg(market),
        side: sideArg(side),
        leverage: lev,
        durationIndex: index,
        collateral: usdBn(collateral),
        limitPrice: usdBn(S * (side === "long" ? 1.005 : 0.995)),
        minQuantityNanos: new BN(Math.floor(q.q * 0.98 * 1e9).toString()),
      })
      .accountsPartial({
        owner: publicKey, ...vaultAccounts(), ownerToken, position,
        priceUpdate: PYTH_FEEDS[market].account, systemProgram: SystemProgram.programId,
      })
      .instruction();
    const r = await send([createAssociatedTokenAccountIdempotentInstruction(publicKey, ownerToken, publicKey, mint), ix]);
    if ("error" in r) return fail(r.error);
    const t = Date.now();
    return {
      ok: true,
      sig: r.sig,
      value: { id: position.toBase58(), asset, side, lev, days, collateral, entry: S, floor: q.floor, cap: q.cap, q: q.q, opened: t, expiry: t + days * 864e5 },
    };
  };

  const closePosition: PangoCtx["closePosition"] = async (id) => {
    const p = byAddress.get(id);
    if (!publicKey || !p) return fail("Position not found.");
    if (p.expiry - Date.now() <= 60e3) return fail("Too close to expiry. It settles at the expiry price.");
    if (spot(p.asset, true) === null) return fail("Waiting for a fresh oracle price.");
    const v = positionValue({ ...p, id });
    const ownerToken = getAssociatedTokenAddressSync(mint, publicKey);
    const ix = await program.methods
      .closePosition(usdBn(v * 0.98))
      .accountsPartial({
        trader: publicKey,
        settlement: { owner: publicKey, ...vaultAccounts(), ownerToken, position: new PublicKey(id), priceUpdate: PYTH_FEEDS[MARKET_OF[p.asset]].account },
      })
      .instruction();
    const r = await send([createAssociatedTokenAccountIdempotentInstruction(publicKey, ownerToken, publicKey, mint), ix]);
    return "error" in r ? fail(r.error) : { ok: true, value: v, sig: r.sig };
  };

  const fade: PangoCtx["fade"] = async (p, frac) => {
    if (!publicKey) return fail("Connect a wallet first.");
    if (p.wallet === owner) return fail("You can't fade your own position.");
    if (!vault || vault.paused) return fail("Fading is paused.");
    if (!vault.volFresh) return fail("Pricing is paused until the volatility update lands. Try again in a minute.");
    if (p.expiry - Date.now() < 60e3) return fail("Settles in under a minute.");
    const S = spot(p.asset, true);
    if (S === null) return fail("Waiting for a fresh oracle price.");
    const shareBps = Math.floor(frac * 1e4);
    if (shareBps < 1) return fail("Enter a larger amount.");
    if (shareBps > 1e4 - Math.round(p.filled * 1e4)) return fail("Only part of this position is left.");
    const t = fadeTerms(p, shareBps / 1e4, S, vault.vol[p.asset], Date.now());
    if (t.stake > balance) return fail("Not enough dollars in your wallet.");
    const nonce = randomU64();
    const position = new PublicKey(p.id);
    const faderToken = getAssociatedTokenAddressSync(mint, publicKey);
    const ix = await program.methods
      .openFade(new BN(nonce.toString()), shareBps, usdBn(t.stake * 1.02 + 0.01))
      .accountsPartial({
        fader: publicKey, ...vaultAccounts(), faderToken, position, fade: fadeAddress(position, publicKey, nonce),
        priceUpdate: PYTH_FEEDS[MARKET_OF[p.asset]].account, systemProgram: SystemProgram.programId,
      })
      .instruction();
    const r = await send([createAssociatedTokenAccountIdempotentInstruction(publicKey, faderToken, publicKey, mint), ix]);
    if ("error" in r) return fail(r.error);
    return {
      ok: true,
      sig: r.sig,
      value: {
        id: fadeAddress(position, publicKey, nonce).toBase58(), posId: p.id, wallet: p.wallet, asset: p.asset, side: p.side, lev: p.lev, days: p.days,
        frac: shareBps / 1e4, stake: t.stake, premium: t.premium, line: t.line, entry: p.entry, floor: p.floor, cap: p.cap, q: p.q, opened: Date.now(), expiry: p.expiry,
      },
    };
  };

  const claim: ChainState["claim"] = async (fillId) => {
    const f = fades.find((x) => x.address === fillId);
    const p = f && byAddress.get(f.position);
    if (!publicKey || !f || !p) return fail("Fade not found.");
    if (!p.settled) return fail("This position hasn't settled yet.");
    const fader = new PublicKey(f.fader);
    const faderToken = getAssociatedTokenAddressSync(mint, fader);
    const ix = await program.methods
      .claimFade()
      .accountsPartial({ fader, ...vaultAccounts(), faderToken, position: new PublicKey(p.address), fade: new PublicKey(f.address) })
      .instruction();
    const r = await send([createAssociatedTokenAccountIdempotentInstruction(publicKey, faderToken, fader, mint), ix]);
    return "error" in r ? fail(r.error) : { ok: true, value: (f.shareBps / 1e4) * (p.reserve - p.payout), sig: r.sig };
  };

  const faucet: PangoCtx["faucet"] = async () => {
    if (!publicKey) return fail("Connect a wallet first.");
    if (dollar === "circleUsdc") {
      window.open("https://faucet.circle.com", "_blank", "noopener");
      return { ok: true, value: "Pick Solana Devnet on Circle's faucet and paste your address." };
    }
    try {
      const res = await fetch("/api/faucet", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ wallet: publicKey.toBase58() }) });
      const body = (await res.json().catch(() => ({}))) as { signature?: string; usd?: number; sol?: number; error?: string };
      if (!res.ok || body.error) return fail(body.error ?? "The faucet is unavailable right now.");
      const parts = [body.usd ? `${body.usd.toLocaleString("en-US")} pangoUSD` : null, body.sol ? `${body.sol} devnet SOL` : null].filter(Boolean);
      return { ok: true, value: `Sent ${parts.join(" and ") || "funds"}`, sig: body.signature };
    } catch {
      return fail("The faucet is unavailable right now.");
    } finally {
      setTimeout(refresh, 2000);
    }
  };

  const chain: ChainState = { dollar, setDollar, vault, vaultLoaded, oracle, book, all, claim };

  return (
    <PangoContext.Provider
      value={{ owner, demo: false, balance, positions, fills, history, openPosition, closePosition, faucet, positionValue, fade, fillValue, chain }}
    >
      {children}
    </PangoContext.Provider>
  );
}

