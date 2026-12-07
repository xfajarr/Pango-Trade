"use client";

import Image from "next/image";
import { useWalletBalances, type WalletAmount } from "@/lib/useWalletBalances";
import { HeaderDisclosure } from "./HeaderDisclosure";

const TOKENS = [
  { symbol: "SOL", name: "Solana", icon: "/solana.png", decimals: 9 },
  { symbol: "USDC", name: "USD Coin", icon: "/usdc.png", decimals: 6 },
] as const;

function formatAmount(value: bigint, decimals: number, maxDecimals = decimals) {
  const digits = value.toString().padStart(decimals + 1, "0");
  const whole = digits.slice(0, -decimals).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const fractional = digits.slice(-decimals).slice(0, maxDecimals).replace(/0+$/, "");
  if (value > BigInt(0) && whole === "0" && !fractional) return `<0.${"0".repeat(maxDecimals - 1)}1`;
  return fractional ? `${whole}.${fractional}` : whole;
}

function Amount({ token, amount, maxDecimals }: { token: (typeof TOKENS)[number]; amount: WalletAmount | null; maxDecimals?: number }) {
  if (!amount) return <>Loading...</>;
  if ("error" in amount) return <>Unavailable</>;
  return <>{formatAmount(amount.value, token.decimals, maxDecimals)}</>;
}

export function WalletBalances() {
  const { connected, amounts, refresh } = useWalletBalances();
  const trigger = connected ? (
    <>
      <span className="header-balance-icons is-compact">
        <Image src="/solana.png" width={16} height={16} alt="" />
        <Image src="/usdc.png" width={16} height={16} alt="" />
      </span>
      <span className="header-balance-amounts num">
        {TOKENS.map((token) => (
          <span className="header-balance-preview" key={token.symbol}>
            <Image src={token.icon} width={16} height={16} alt="" />
            <span className="header-balance-amount"><Amount token={token} amount={amounts?.[token.symbol] ?? null} maxDecimals={token.symbol === "SOL" ? 4 : 2} /></span>
            <span className="header-option-symbol">{token.symbol}</span>
          </span>
        ))}
      </span>
    </>
  ) : (
    <>
      <span className="header-balance-icons">
        <Image src="/solana.png" width={16} height={16} alt="" />
        <Image src="/usdc.png" width={16} height={16} alt="" />
      </span>
      <span className="header-balance-label">Balances</span>
    </>
  );
  return (
    <HeaderDisclosure label={connected ? "Wallet balances" : "Balances"} trigger={trigger}>
      <p className="header-disclosure-heading">Wallet balances <span className="header-disclosure-caption">Devnet</span></p>
      {!connected ? (
        <p className="header-disclosure-note">Connect a wallet to view its Devnet balances.</p>
      ) : (
        <>
          {TOKENS.map((token) => (
            <div className="header-option" key={token.symbol}>
              <span className="header-option-token">
                <Image src={token.icon} width={16} height={16} alt="" />
                <span>{token.name} <span className="header-option-symbol">{token.symbol}</span></span>
              </span>
              <span className="header-option-amount num"><Amount token={token} amount={amounts?.[token.symbol] ?? null} /></span>
            </div>
          ))}
          <button className="header-option-refresh" onClick={refresh} disabled={!amounts?.SOL || !amounts?.USDC}>Refresh</button>
        </>
      )}
    </HeaderDisclosure>
  );
}
