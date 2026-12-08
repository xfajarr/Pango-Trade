"use client";

import { useEffect, useState } from "react";
import { useConnection, useWallet } from "@solana/wallet-adapter-react";
import { PublicKey, type Connection } from "@solana/web3.js";

import { MINTS } from "@pango/sdk";

const DEVNET_USDC_MINT = MINTS.circleUsdc;
export const BALANCES_EVENT = "pango:balances";

export type WalletAmount = { value: bigint } | { error: true };
type Amounts = Partial<Record<"SOL" | "USDC" | "pangoUSD", WalletAmount>>;

export async function readUsdc(connection: Connection, owner: PublicKey, mint = DEVNET_USDC_MINT): Promise<bigint> {
  const { value } = await connection.getParsedTokenAccountsByOwner(owner, { mint }, "confirmed");
  return value.reduce((total, account) => {
    const amount: unknown = account.account.data.parsed.info.tokenAmount.amount;
    if (typeof amount !== "string" || !/^\d+$/.test(amount)) throw new Error("Invalid token balance");
    return total + BigInt(amount);
  }, BigInt(0));
}

export function useWalletBalances() {
  const { connection } = useConnection();
  const { publicKey } = useWallet();
  const owner = publicKey?.toBase58() ?? null;
  const [snapshot, setSnapshot] = useState<{ owner: string; connection: Connection; request: number; amounts: Amounts } | null>(null);
  const [request, setRequest] = useState(0);
  useEffect(() => {
    if (!owner) return;
    let active = true;
    const addressOwner = owner;
    const address = new PublicKey(addressOwner);
    function read(symbol: keyof Amounts, promise: Promise<bigint>) {
      function save(amount: WalletAmount) {
        if (!active) return;
        setSnapshot((previous) => {
          const current = previous?.owner === addressOwner && previous.connection === connection && previous.request === request;
          return { owner: addressOwner, connection, request, amounts: { ...(current ? previous.amounts : {}), [symbol]: amount } };
        });
      }
      void promise.then((value) => save({ value }), () => save({ error: true }));
    }
    read("SOL", connection.getBalance(address, "confirmed").then(BigInt));
    read("USDC", readUsdc(connection, address));
    read("pangoUSD", readUsdc(connection, address, MINTS.pangoUsd));
    return () => {
      active = false;
    };
  }, [connection, owner, request]);
  useEffect(() => {
    if (!owner) return;
    const bump = () => setRequest((value) => value + 1);
    const id = setInterval(bump, 10_000);
    window.addEventListener(BALANCES_EVENT, bump);
    return () => {
      clearInterval(id);
      window.removeEventListener(BALANCES_EVENT, bump);
    };
  }, [owner]);
  const amounts = snapshot?.owner === owner && snapshot.connection === connection && snapshot.request === request ? snapshot.amounts : null;
  return { connected: owner !== null, amounts, refresh: () => setRequest((value) => value + 1) };
}
