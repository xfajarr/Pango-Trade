"use client";

import Link from "next/link";

const hardNav = (e: React.MouseEvent<HTMLAnchorElement>) => {
  if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
  e.preventDefault();
  window.location.assign(e.currentTarget.href);
};
import { usePathname } from "next/navigation";
import { useRef, useState } from "react";
import { useWallet } from "@solana/wallet-adapter-react";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { useMarket } from "@/state/market";
import { usePango } from "@/state/pango";
import { num, pct, shortAddr } from "@/lib/format";
import { MARKET_COIN_IDS, MARKET_SOURCE_LABELS, MARKET_SYMBOLS, isFreshMarketPrice } from "@/lib/marketPrices";
import { useWalletSession } from "@/lib/useWalletSession";
import { useToast } from "./Toasts";
import { TokenLogo } from "./TokenLogo";
import { DotGlow } from "./DotGlow";
import { Slide } from "@/components/Slide";
import { NetworkSelect } from "./NetworkSelect";
import { WalletBalances } from "./WalletBalances";

/** Bottom tab bar icons for phones (18px line icons, currentColor). */
const TAB_ICONS: Record<string, React.ReactNode> = {
  "/perps": <path d="M3 14l4-5 3 3 5-7M12 5h3v3" />,
  "/fade": <><path d="M4 7h11l-3-3" /><path d="M16 13H5l3 3" /></>,
  "/leaderboard": <><path d="M6 3h8v4a4 4 0 0 1-8 0V3z" /><path d="M6 5H3.5a2.5 2.5 0 0 0 2.5 3M14 5h2.5A2.5 2.5 0 0 1 14 8M10 11v3M7 17h6M8 14h4" /></>,
  "/portfolio": <><rect x="3" y="5" width="14" height="11" rx="2.5" /><path d="M13 10.5h4M3 8h14" /></>,
};

const NAV = [
  { href: "/perps", label: "Perps" },
  { href: "/fade", label: "Fade" },
  { href: "/leaderboard", label: "Leaderboard" },
  { href: "/portfolio", label: "Portofolio" },
];

/** Price with sensible precision for anything from BTC to BONK. */
function coinPrice(p: number) {
  if (p >= 1000) return "$" + num(p, 0);
  if (p >= 1) return "$" + num(p, 2);
  if (p >= 0.01) return "$" + num(p, 4);
  return "$" + p.toPrecision(3);
}

function Marquee() {
  const { quotes, coins, now } = useMarket();
  const liveRows = MARKET_SYMBOLS.map((symbol) => {
    const id = MARKET_COIN_IDS[symbol];
    const coin = coins.find((c) => c.id === id);
    const quote = quotes[symbol];
    return {
      id,
      symbol,
      price: quote?.price ?? coin?.price,
      stale: !!quote && !isFreshMarketPrice(quote.publishTime, now),
      snapshot: !quote && !!coin,
      label: quote ? MARKET_SOURCE_LABELS[quote.source] : coin ? "CoinGecko market snapshot" : undefined,
      change24h: coin?.change24h,
      image: coin?.image,
    };
  });
  const extras = coins.filter((c) => !liveRows.some((r) => r.id === c.id)).map((c) => ({ ...c, stale: false, snapshot: false, label: "CoinGecko market snapshot" }));
  const items = [...liveRows, ...extras];
  const row = (dup: boolean) =>
    items.map((c) => (
      <div className="mq" key={(dup ? "b" : "a") + c.id} aria-hidden={dup || undefined}>
        <TokenLogo src={c.image} size={14} alt={dup ? "" : c.id} />
        <span className="sym">{c.symbol}</span>
        {c.price === undefined ? (
          <span className="num muted">Unavailable</span>
        ) : (
          <span className="num" title={c.label}>
            {coinPrice(c.price)}
            {c.stale && <span className="muted"> Delayed</span>}
            {c.snapshot && <span className="muted"> Snapshot</span>}
          </span>
        )}
        {c.change24h !== undefined && <span className={`num ${c.change24h < 0 ? "down" : "up"}`}>{pct(c.change24h, 2)}</span>}
      </div>
    ));
  return (
    <div className="marquee" aria-label="Token prices">
      <div className="marquee-track">{row(false)}{row(true)}</div>
    </div>
  );
}

const WALLET_ACTION_LABELS = { challenge: "Preparing sign-in...", signature: "Check your wallet", verify: "Verifying...", signOut: "Signing out...", disconnect: "Disconnecting..." } as const;

function WalletButton() {
  const { publicKey, connecting } = useWallet();
  const { setVisible } = useWalletModal();
  const { demo } = usePango();
  const toast = useToast();
  const auth = useWalletSession();
  const [menu, setMenu] = useState(false);
  const addressButton = useRef<HTMLButtonElement>(null);
  const status = auth.action ? WALLET_ACTION_LABELS[auth.action] : null;
  const signOutButton = auth.hasSession && (
    <button className="btn" disabled={auth.pending || auth.checking} onClick={() => runAuth(auth.signOut)}>Sign out</button>
  );

  function runAuth(action: () => Promise<void>) {
    void action().catch((error: unknown) => toast("Pango account", error instanceof Error ? error.message : "Try again.", "down"));
  }

  if (!publicKey && demo)
    return (
      <div className="wallet">
        <span className="addr num" title="Dev demo mode: trades stay local and are not ranked">Demo wallet</span>
        {signOutButton}
      </div>
    );

  if (!publicKey)
    return (
      <div className="wallet">
        <button className="btn connect-btn" style={{ height: 42, padding: "0 18px" }} onClick={() => setVisible(true)} disabled={connecting || auth.pending}>
          {connecting ? "Connecting…" : "Connect wallet"}
        </button>
        {signOutButton}
      </div>
    );

  return (
    <div className="wallet" style={{ position: "relative" }}>
      <span className="wallet-sr-status" role="status">{status}</span>
      <button className="addr num" ref={addressButton} title={publicKey.toBase58()} onClick={() => setMenu((m) => !m)} aria-expanded={menu}>{status ?? shortAddr(publicKey.toBase58())}</button>
      {menu && (
        <div className="menu" onKeyDown={(e) => { if (e.key === "Escape") { setMenu(false); addressButton.current?.focus(); } }}>
          {auth.checking ? <p role="status">Checking session...</p> : (
            <>
              {auth.signedIn && <p role="status">Signed in to Pango</p>}
              {auth.restoreError && <p role="status">Could not restore your session.</p>}
              {!auth.signedIn && !auth.pending && (
                <button onClick={() => runAuth(auth.signIn)}>Sign in to Pango</button>
              )}
              {auth.hasSession && (
                <button disabled={auth.pending || auth.checking} onClick={() => runAuth(auth.signOut)}>Sign out{auth.signedIn ? "" : " of previous wallet"}</button>
              )}
            </>
          )}
          <button onClick={() => { navigator.clipboard?.writeText(publicKey.toBase58()).catch(() => {}); setMenu(false); }}>Copy address</button>
          <button disabled={auth.pending || auth.checking} onClick={() => { setVisible(true); setMenu(false); }}>Change wallet</button>
          <button disabled={auth.pending || auth.checking} onClick={() => { setMenu(false); runAuth(auth.disconnect); }}>Disconnect</button>
        </div>
      )}
    </div>
  );
}

export function TopBar() {
  const path = usePathname();
  return (
    <>
    <header className="top">
      <Marquee />
      <div className="gut top-bar">
        <DotGlow origin={[0.5, 0]} reach={0.45} strength={0.9} />
        <div className="top-in max">
          <Link className="brand" href="/perps" onClick={hardNav} aria-label="Pango home">
            <span>pango</span>
          </Link>
          <Slide as="nav" className="nav" aria-label="Main">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} onClick={hardNav} aria-current={path.startsWith(n.href) ? "page" : undefined}>{n.label}</Link>
            ))}
          </Slide>
          <div className="top-right">
            <NetworkSelect />
            <WalletBalances />
            <WalletButton />
          </div>
        </div>
      </div>
    </header>
    {/* phones: the main nav moves to a tab bar at the bottom (outside the header, whose backdrop blur would trap a fixed child) */}
    <nav className="tabbar" aria-label="Main">
      {NAV.map((n) => (
        <Link key={n.href} href={n.href} onClick={hardNav} aria-current={path.startsWith(n.href) ? "page" : undefined}>
          <svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{TAB_ICONS[n.href]}</svg>
          <span>{n.label}</span>
        </Link>
      ))}
    </nav>
    </>
  );
}
