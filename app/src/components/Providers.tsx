"use client";

import { useEffect, useMemo, useState } from "react";
import { ConnectionProvider, WalletProvider } from "@solana/wallet-adapter-react";
import { clusterApiUrl } from "@solana/web3.js";
import { MarketProvider } from "@/state/market";
import { PangoProvider } from "@/state/pango";
import { ToastProvider } from "./Toasts";
import { WalletConnectModalProvider } from "./WalletConnectModal";
import "@solana/wallet-adapter-react-ui/styles.css";

export function Providers({ children }: { children: React.ReactNode }) {
  const endpoint = typeof window === "undefined" ? clusterApiUrl("devnet") : `${window.location.origin}/api/rpc`;
  const config = useMemo(() => ({ commitment: "confirmed" as const, wsEndpoint: process.env.NEXT_PUBLIC_SOLANA_WS || "wss://api.devnet.solana.com" }), []);
  // Phantom, Solflare, Backpack etc. register themselves through Wallet Standard.
  const wallets = useMemo(() => [], []);
  // Everything here is live, clock-driven client state; render after mount to avoid SSR mismatches.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted) return <div style={{ minHeight: "100vh", background: "var(--bg)" }} />;
  return (
    <ConnectionProvider endpoint={endpoint} config={config}>
      <WalletProvider wallets={wallets} autoConnect>
        <WalletConnectModalProvider>
          <ToastProvider>
            <MarketProvider>
              <PangoProvider>{children}</PangoProvider>
            </MarketProvider>
          </ToastProvider>
        </WalletConnectModalProvider>
      </WalletProvider>
    </ConnectionProvider>
  );
}
