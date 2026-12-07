"use client";
import dynamic from "next/dynamic";
import { DURATIONS, durLabel, maxLevFor } from "@/lib/durations";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { PriceChart, type ChartLevel } from "@/components/PriceChart";
import { DotGlow } from "@/components/DotGlow";
import { Payoff } from "@/components/Payoff";
import { PositionsTable } from "@/components/PositionsTable";
import { AssetSwitcher } from "@/components/AssetSwitcher";
import { ArrowIcon, LeverageSlider } from "@/components/LeverageSlider";
import { useToast } from "@/components/Toasts";
import { useMarket } from "@/state/market";
import { MIN_COLLATERAL, usePango } from "@/state/pango";
import { quote, perpLiq, volMarkup, OPEN_FEE, type Asset, type Side } from "@/lib/pricing";
import { num, pct, px, signedUsd, usd, utcTime } from "@/lib/format";
import { MARKET_SOURCE_LABELS } from "@/lib/marketPrices";
import { Slide } from "@/components/Slide";
import { Skel } from "@/components/Skel";

const TFS = [
  { g: 60, label: "1m" },
  { g: 900, label: "15m" },
  { g: 3600, label: "1h" },
  { g: 21600, label: "6h" },
];

const SolLiveChart = dynamic(() => import("@/components/SolLiveChart").then((mod) => mod.SolLiveChart), { ssr: false, loading: () => <div className="sol-live-status" role="status">Loading live chart...</div> });

const compact = (n: number) => "$" + new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(n);

const QUICK = [25, 100, 250, 500];

function settleAt(now: number, days: number) {
  const d = new Date(now + days * 864e5);
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
  return `${day} · ${d.toISOString().slice(11, 16)}`;
}

export default function PerpsPage() {
  const { assets, quotes, now, coin } = useMarket();
  const { balance, positions, openPosition, owner } = usePango();
  const { setVisible } = useWalletModal();
  const toast = useToast();

  const [asset, setAsset] = useState<Asset>("SOL");
  const [timeframe, setTimeframe] = useState<number | "live">("live");
  const [side, setSide] = useState<Side>("long");
  const [lev, setLev] = useState(5);
  const [days, setDays] = useState(1);
  const maxLev = maxLevFor(days);
  const pickDuration = (d: number) => {
    setDays(d);
    const cap = maxLevFor(d);
    if (lev > cap) {
      setLev(cap);
      toast(`Leverage set to ${cap}x`, `${durLabel(d)} positions go up to ${cap}x.`);
    }
  };
  const [raw, setRaw] = useState("");
  const [details, setDetails] = useState(false);
  useEffect(() => {
    if (!details) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDetails(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [details]);
  const collateral = parseFloat(raw.replace(/,/g, "")) || 0;
  const maxAmt = Math.floor(balance * 100) / 100;

  const m = assets[asset];
  const quoteSource = quotes[asset]?.source;
  const c = coin(asset);
  const q = quote(side, m.price || 1, lev, days, collateral, m.vol);
  const liq = perpLiq(side, q.S, lev);
  const ch = c ? c.change24h : m.open24 ? m.price / m.open24 - 1 : 0;
  const show = m.ready && collateral > 0;

  const levels = useMemo<ChartLevel[]>(
    () => (show ? [
      { price: liq, color: "#f5b94a", title: "Perp liq" },
      { price: q.floor, color: "#f8607a", title: "Floor" },
      { price: q.cap, color: "#34d399", title: "Cap" },
      { price: q.breakeven, color: "#8a8f98", title: "Breakeven" },
    ] : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [show, Math.round(liq * 100), Math.round(q.floor * 100), Math.round(q.cap * 100), Math.round(q.breakeven * 100)],
  );

  let cta = `${side === "long" ? "Long" : "Short"} ${asset} ${lev}x with ${usd(collateral, 0)}`;
  let disabled = false;
  if (!m.ready) { cta = m.price ? "Market price delayed…" : "Waiting for market price…"; disabled = true; }
  else if (!(collateral > 0)) { cta = "Enter an amount"; disabled = true; }
  else if (collateral < MIN_COLLATERAL) { cta = `Minimum ${MIN_COLLATERAL} USDC`; disabled = true; }
  else if (collateral > balance) { cta = "Not enough USDC"; disabled = true; }

  const submit = () => {
    if (!owner) { toast("Connect a wallet to open this position", "Your settings stay as they are. Click again once connected."); return setVisible(true); }
    const r = openPosition({ asset, side, lev, days, collateral });
    if (typeof r === "string") return toast(r, undefined, "down");
    toast(`Opened ${side === "long" ? "Long" : "Short"} ${asset} ${lev}x`, undefined, "up", {
      label: "Position opened",
      value: usd(r.collateral),
      pct: `max loss · ${durLabel(r.days)}`,
      left: `${asset} ${side === "long" ? "Long" : "Short"} ${lev}x · floor ${px(asset, r.floor)}`,
      right: `Settles ${utcTime(r.expiry)}`,
    });
  };

  return (
    <div className="page">
      <div className="perps">
        <div className="col">
          <div className="frame">
            <div className="fh chart-head">
              <AssetSwitcher
                value={asset}
                onChange={(next) => {
                  setAsset(next);
                  if (next !== "SOL" && timeframe === "live") setTimeframe(900);
                }}
              />
              <div className="mkt-stats">
                <div className="bigpx">{m.price > 0 ? px(asset, m.price) : <Skel w={90} />}</div>
                <div className="stat"><span>24h change</span><span className={ch >= 0 ? "up" : "down"}>{m.ready ? pct(ch, 2) : <Skel w={48} />}</span></div>
                <div className="stat hide-s"><span>24h high</span><span>{c ? px(asset, c.high24h) : <Skel />}</span></div>
                <div className="stat hide-s"><span>24h low</span><span>{c ? px(asset, c.low24h) : <Skel />}</span></div>
                <div className="stat hide-s"><span>24h vol</span><span>{c ? compact(c.volume24h) : <Skel />}</span></div>
                <div className="stat hide-s"><span title="Realized volatility, 7 days">Vol 7d</span><span>{(m.vol * 100).toFixed(0)}%</span></div>
                <div className="stat hide-s"><span>Paper price feed</span><span>{m.ready && quoteSource ? MARKET_SOURCE_LABELS[quoteSource] : m.price > 0 ? "Delayed" : "Connecting"}</span></div>
              </div>
              <Slide className="seg">
                {asset === "SOL" && (
                  <button type="button" aria-pressed={timeframe === "live"} onClick={() => setTimeframe("live")}>
                    Live
                  </button>
                )}
                {TFS.map((t) => (
                  <button key={t.g} type="button" aria-pressed={timeframe === t.g} onClick={() => setTimeframe(t.g)}>
                    {t.label}
                  </button>
                ))}
              </Slide>
            </div>
            <div className="chart-box">
              {timeframe === "live" ? (
                <SolLiveChart />
              ) : (
                <>
                  <PriceChart asset={asset} granularity={timeframe} levels={levels} />
                  {show && (
                    <div className="chart-legend">
                      <span title="Where a normal perp at this leverage gets liquidated. Pango ignores it."><i style={{ color: "var(--warn)" }} />Perp liq {px(asset, liq)} ({pct(liq / q.S - 1, 1)})</span>
                      <span><i style={{ color: "var(--down)" }} />Floor {px(asset, q.floor)} ({pct(q.floor / q.S - 1, 1)})</span>
                      <span><i style={{ color: "var(--up)" }} />Cap {px(asset, q.cap)} ({pct(q.cap / q.S - 1, 1)})</span>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          <div className="frame">
            <div className="fh">
              <Slide className="tabs"><button aria-pressed="true">Positions<span className="n">{positions.length}</span></button></Slide>
              <span className="muted" style={{ fontSize: 14 }}>Liquidations: <span className="num">0</span></span>
            </div>
            <PositionsTable />
          </div>
        </div>

        <aside className="frame order" aria-label="Open position">
          <DotGlow origin={[1, 0]} reach={0.55} strength={0.6} glow={false} />
          <div className="fh"><h2>Open position</h2><span className="chip acc">No liquidation</span></div>
          <div className="form">
            <Slide className="side">
              <button className="l" aria-pressed={side === "long"} onClick={() => setSide("long")}><ArrowIcon dir="up" />Long</button>
              <button className="s" aria-pressed={side === "short"} onClick={() => setSide("short")}><ArrowIcon dir="down" />Short</button>
            </Slide>

            <div className="field">
              <div className="field-top"><label htmlFor="collateral">You pay (max loss)</label><span>Balance <span className="num">{num(balance)}</span></span></div>
              <div className="inp"><input id="collateral" inputMode="decimal" autoComplete="off" placeholder="0" value={raw} onChange={(e) => setRaw(e.target.value)} /><span className="unit">USDC</span><button className="max" onClick={() => setRaw(String(maxAmt))} disabled={!(balance > 0)}>Max</button></div>
              <div className="quick">
                {QUICK.map((v) => <button key={v} aria-pressed={collateral === v} onClick={() => setRaw(String(v))}>{v}</button>)}
              </div>
            </div>

            <div className="field">
              <div className="field-top"><span id="lev-label">Leverage</span><span>2x to {maxLev}x</span></div>
              <LeverageSlider value={lev} max={maxLev} onChange={setLev} />
            </div>

            <div className="field">
              <div className="field-top"><span>Settles in</span><span className="num">{settleAt(now, days)} UTC</span></div>
              <Slide className="dur">
                {DURATIONS.map((d) => (
                  <button key={d.label} aria-pressed={days === d.days} onClick={() => pickDuration(d.days)}>{d.label}</button>
                ))}
              </Slide>
            </div>

            <div className="summary">
              <div><span>Max loss</span><b className="num">{usd(Math.max(collateral, 0))}</b></div>
              <div><span>Max profit</span><b className="num up">{signedUsd(show ? q.maxProfit : 0)}</b></div>
              <div><span>Floor at expiry</span><b className="num">{m.ready ? px(asset, q.floor) : <Skel />}</b></div>
              <div><span>Cap</span><b className="num">{m.ready ? px(asset, q.cap) : <Skel />}</b></div>
            </div>

            <button className="cta" onClick={submit} disabled={disabled}>{cta}</button>

            <button className="details-toggle" aria-haspopup="dialog" onClick={() => setDetails(true)}>
              Details
              <svg width="12" height="12" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="M5.25 3.5 8.75 7l-3.5 3.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>

            {details && createPortal(
              <div className="modal" onClick={(e) => e.target === e.currentTarget && setDetails(false)}>
                <div className="dlg" role="dialog" aria-modal="true" aria-labelledby="details-title">
                  <div className="dlg-head">
                    <div>
                      <h3 id="details-title">Position details</h3>
                      <p className="num">{asset} {side === "long" ? "Long" : "Short"} {lev}x · {usd(collateral, 0)} · {durLabel(days)}</p>
                    </div>
                    <button className="dlg-x" aria-label="Close" onClick={() => setDetails(false)}>
                      <svg width="14" height="14" viewBox="0 0 14 14" fill="none" aria-hidden="true"><path d="m3.5 3.5 7 7m0-7-7 7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                    </button>
                  </div>
                  <div className="dlg-body">
                    {show && <div className="payoff"><Payoff q={q} side={side} collateral={collateral} /></div>}
                    <div className="rows">
                      <div><span>A normal {lev}x perp liquidates at</span><span>{m.ready ? px(asset, liq) : <Skel />}</span></div>
                      <div><span>Floor (checked at expiry)</span><span>{m.ready ? px(asset, q.floor) : <Skel />}</span></div>
                      <div><span>Cap (max profit)</span><span>{m.ready ? px(asset, q.cap) : <Skel />}</span></div>
                      <div><span>Exposure</span><span>{show ? `${usd(q.exposure)} · ${(q.exposure / collateral).toFixed(2)}x` : `${usd(0)} · 0.00x`}</span></div>
                      <div><span>Max loss</span><span className="down">{signedUsd(-collateral)}</span></div>
                      <div><span>Max profit</span><span className="up">{show ? `${signedUsd(q.maxProfit)} (${(q.maxProfit / collateral).toFixed(1)}x)` : `${signedUsd(0)} (0.0x)`}</span></div>
                      <div><span>Breakeven at expiry</span><span>{m.ready ? px(asset, q.breakeven) : <Skel />}</span></div>
                      <div><span>Fee ({(OPEN_FEE * 100).toFixed(1)}%)</span><span>{usd(q.fee)}</span></div>
                      <div><span>Vault locks for this trade</span><span>{usd(show ? q.maxPayout - collateral : 0)}</span></div>
                      <div><span>Pricing vol (7d realized +{Math.round((volMarkup(days) - 1) * 100)}%)</span><span>{(m.vol * volMarkup(days) * 100).toFixed(0)}%</span></div>
                    </div>
                    <div className="note">
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.5 2.5 3.8v3.9c0 3.2 2.3 6 5.5 6.8 3.2-.8 5.5-3.6 5.5-6.8V3.8L8 1.5Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /><path d="m5.6 8 1.7 1.7 3.2-3.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      <span>Price can wick through your floor and the position stays open. Only the oracle price at expiry counts.</span>
                    </div>
                  </div>
                  <div className="dlg-foot">
                    <button className="cta" onClick={() => { setDetails(false); submit(); }} disabled={disabled}>{cta}</button>
                  </div>
                </div>
              </div>,
              document.body,
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
