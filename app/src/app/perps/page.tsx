"use client";
import { DURATIONS, SIM_DURATIONS, durLabel, maxLevFor } from "@/lib/durations";

import { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { PriceChart, type ChartLevel, type ChartMode, type ChartSegment } from "@/components/PriceChart";
import { LiveChart } from "@/components/LiveChart";
import { autoTimeframe, toCandles } from "@/lib/ticks";
import { DotGlow } from "@/components/DotGlow";
import { Payoff } from "@/components/Payoff";
import { PositionsTable } from "@/components/PositionsTable";
import { AssetSwitcher } from "@/components/AssetSwitcher";
import { ArrowIcon, LeverageSlider } from "@/components/LeverageSlider";
import { useToast } from "@/components/Toasts";
import { useMarket } from "@/state/market";
import { MIN_COLLATERAL, usePango } from "@/state/pango";
import { quote, perpLiq, volMarkup, OPEN_FEE, type Asset, type Side } from "@/lib/pricing";
import { assetLabel, countdown, num, pct, px, signedUsd, usd, utcTime } from "@/lib/format";
import { MARKET_SOURCE_LABELS } from "@/lib/marketPrices";
import { Slide } from "@/components/Slide";
import { Skel } from "@/components/Skel";
import { TxLink } from "@/components/TxLink";
import { DOLLAR_LABEL } from "@/state/context";
import { usePythTicks } from "@/lib/usePythTicks";
import { SIM_SCENARIOS, simScenarioAt } from "@pango/sdk";
import { useSimControl } from "@/lib/useSimControl";

const FAST_TFS = [
  { g: 1, label: "1s" },
  { g: 5, label: "5s" },
  { g: 15, label: "15s" },
  { g: 60, label: "1m" },
];

const TFS = [
  { g: 1, label: "1s" },
  { g: 5, label: "5s" },
  { g: 15, label: "15s" },
  { g: 60, label: "1m" },
  { g: 900, label: "15m" },
  { g: 3600, label: "1h" },
  { g: 21600, label: "6h" },
];

const compact = (n: number) => "$" + new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 }).format(n);

const QUICK = [25, 100, 250, 500];
const MIN_AUTO_BARS = 30;

function settleAt(now: number, days: number) {
  const d = new Date(now + days * 864e5);
  const day = d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
  return `${day} · ${d.toISOString().slice(11, 16)}`;
}

export default function PerpsPage() {
  const { assets, quotes, now, coin, simTicks } = useMarket();
  const { balance, positions, openPosition, owner, chain, faucet } = usePango();
  const unit = chain ? DOLLAR_LABEL[chain.dollar] : "USDC";
  const [busy, setBusy] = useState(false);
  const { setVisible } = useWalletModal();
  const toast = useToast();

  const [asset, setAssetState] = useState<Asset>("SOL");
  const [tfPick, setTfPick] = useState<{ key: string; g: number } | null>(null);
  const [modePick, setModePick] = useState<ChartMode | null>(null);
  const [simBusy, setSimBusy] = useState(false);
  const [chartView, setChartView] = useState<"chart" | "live">("chart");
  const sim = asset === "SIM";
  const durations = sim ? SIM_DURATIONS : DURATIONS;
  const setAsset = (a: Asset) => {
    setAssetState(a);
    if (a === "SIM") {
      setDays(SIM_DURATIONS[0].days);
    } else if (sim) {
      setDays(DURATIONS[0].days);
    }
  };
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
  const quoteSource = asset === "SIM" ? undefined : quotes[asset]?.source;
  const pythTicks = usePythTicks(asset, !!chain && !sim);
  const ticks = sim ? simTicks : pythTicks;
  const tfs = sim ? FAST_TFS : TFS;
  const simControl = useSimControl(sim);
  const fallbackScen = simScenarioAt(Math.floor(now / 1000));
  const simList = simControl.state?.scenarios ?? SIM_SCENARIOS;
  const activeScen = simControl.state?.scenario ?? fallbackScen.scenario;
  const scenLeft = simControl.state ? Math.max(0, simControl.state.endsAt * 1000 - now) : fallbackScen.left * 1000;
  const activeIdx = simList.findIndex((x) => x.id === activeScen.id);
  const nextScen = simList[(activeIdx + 1) % simList.length] ?? activeScen;
  const startScenario = async (id: string) => {
    setSimBusy(true);
    const r = await simControl.start(id).finally(() => setSimBusy(false));
    if (!r.ok) toast(r.error, undefined, "down");
  };
  const c = coin(asset);
  const oracle = chain?.oracle[asset];
  const oracleAge = oracle ? Math.max(0, Math.round(now / 1000 - oracle.publishTime)) : Infinity;
  const ready = chain ? oracleAge <= 55 : m.ready;
  const S = chain && oracle && ready ? oracle.price : m.price;
  const vol = chain?.vault ? chain.vault.vol[asset] : m.vol;
  const q = quote(side, S || 1, lev, days, collateral, vol);
  const liq = perpLiq(side, q.S, lev);
  const ch = c ? c.change24h : m.open24 ? m.price / m.open24 - 1 : 0;
  const show = ready && collateral > 0;

  const mine = positions.find((p) => p.asset === asset && p.expiry > now);
  const mineBe = mine && mine.q > 0 ? (mine.side === "long" ? mine.floor + mine.collateral / mine.q : mine.floor - mine.collateral / mine.q) : 0;
  const anchor = Math.floor(now / 60e3) * 60e3;
  const durMs = days * 864e5;
  const viewFrom = mine ? mine.opened : show ? anchor - durMs / 2 : undefined;
  const viewTo = mine ? mine.expiry : show ? anchor + durMs : undefined;
  const secondsLeft = mine ? Math.max(1, (mine.expiry - now) / 1000) : days * 86400;
  const focusKey = `${asset}:${mine?.id ?? ""}`;
  const wantedTf = autoTimeframe(secondsLeft, sim);
  const tickBars = useMemo(() => (wantedTf < 60 ? toCandles(ticks, wantedTf).length : Infinity), [ticks, wantedTf]);
  const autoTf = wantedTf < 60 && tickBars < MIN_AUTO_BARS ? 60 : wantedTf;
  const timeframe = tfPick && tfPick.key === focusKey && tfs.some((t) => t.g === tfPick.g) ? tfPick.g : tfs.some((t) => t.g === autoTf) ? autoTf : tfs[0].g;
  const setTimeframe = (g: number) => setTfPick({ key: focusKey, g });
  const chartMode: ChartMode = modePick ?? (timeframe === 1 ? "line" : "candle");
  const setChartMode = (m: ChartMode) => setModePick(m);
  const segFrom = viewFrom ?? 0;
  const segTo = viewTo ?? 0;
  const segFloor = mine ? mine.floor : q.floor;
  const segCap = mine ? mine.cap : q.cap;
  const segBe = mine ? mineBe : q.breakeven;
  const hasSegs = !!mine || show;
  const segments = useMemo<ChartSegment[]>(
    () => hasSegs ? [
      { price: segFloor, color: "#f8607a", title: mine ? "Your floor" : "Floor", from: mine ? segFrom : anchor, to: segTo },
      { price: segCap, color: "#34d399", title: mine ? "Your cap" : "Cap", from: mine ? segFrom : anchor, to: segTo },
      { price: segBe, color: "#e8eaed", title: mine ? "Your breakeven" : "Breakeven", from: mine ? segFrom : anchor, to: segTo },
    ] : [],
    [hasSegs, mine, segFrom, segTo, anchor, segFloor, segCap, segBe],
  );
  const levels = useMemo<ChartLevel[]>(() => (!mine && show ? [{ price: liq, color: "#f5b94a", title: "Perp liq" }] : []), [mine, show, liq]);

  let cta = `${side === "long" ? "Long" : "Short"} ${assetLabel(asset)} ${lev}x with ${usd(collateral, 0)}`;
  let disabled = false;
  const v = chain?.vault;
  if (chain && !chain.vaultLoaded) { cta = "Loading the vault…"; disabled = true; }
  else if (chain && !v) { cta = `The ${unit} vault isn't open yet`; disabled = true; }
  else if (v?.paused) { cta = "New positions are paused"; disabled = true; }
  else if (v && !v.volFresh) { cta = "Pricing paused · volatility update due"; disabled = true; }
  else if (!ready) { cta = chain ? "Waiting for the oracle price…" : m.price ? "Market price delayed…" : "Waiting for market price…"; disabled = true; }
  else if (!(collateral > 0)) { cta = "Enter an amount"; disabled = true; }
  else if (collateral < MIN_COLLATERAL) { cta = `Minimum ${MIN_COLLATERAL} ${unit}`; disabled = true; }
  else if (chain && collateral > 1000) { cta = `Maximum 1,000 ${unit} per trade`; disabled = true; }
  else if (owner && collateral > balance) { cta = `Not enough ${unit}`; disabled = true; }
  else if (v && q.maxPayout > v.room[side]) { cta = "Vault is full for this side · try less"; disabled = true; }
  if (busy) { cta = "Confirm in your wallet…"; disabled = true; }

  const submit = async () => {
    if (!owner) { toast("Connect a wallet to open this position", "Your settings stay as they are. Click again once connected."); return setVisible(true); }
    setBusy(true);
    const r = await openPosition({ asset, side, lev, days, collateral }).finally(() => setBusy(false));
    if (!r.ok) return toast(r.error, undefined, "down");
    const p = r.value;
    toast(`Opened ${side === "long" ? "Long" : "Short"} ${assetLabel(asset)} ${lev}x`, <TxLink sig={r.sig} />, "up", {
      label: "Position opened",
      value: usd(p.collateral),
      pct: `max loss · ${durLabel(p.days)}`,
      left: `${assetLabel(asset)} ${side === "long" ? "Long" : "Short"} ${lev}x · worth $0 ${side === "long" ? "below" : "above"} ${px(asset, p.floor)}`,
      right: `Settles ${utcTime(p.expiry)}`,
    });
  };
  const getFunds = async () => {
    if (!owner) return setVisible(true);
    const r = await faucet();
    toast(r.ok ? r.value : r.error, r.ok ? <TxLink sig={r.sig} /> : undefined, r.ok ? "up" : "down");
  };

  return (
    <div className="page">
      <div className="perps">
        <div className="col">
          <div className="frame">
            <div className="fh chart-head">
              <AssetSwitcher value={asset} onChange={setAsset} />
              <div className="mkt-stats">
                <div className="bigpx">{m.price > 0 ? px(asset, m.price) : <Skel w={90} />}</div>
                {sim ? (
                  <>
                    <div className="stat"><span>Scenario</span><span>{activeScen.title}</span></div>
                    <div className="stat"><span>Next in</span><span className="num">{countdown(scenLeft)}</span></div>
                    <div className="stat hide-s"><span>Sim oracle</span><span>{oracle ? (ready ? `${oracleAge}s old` : "Stale") : "Connecting"}</span></div>
                  </>
                ) : (<>
                <div className="stat"><span>24h change</span><span className={ch >= 0 ? "up" : "down"}>{m.ready ? pct(ch, 2) : <Skel w={48} />}</span></div>
                <div className="stat hide-s"><span>24h high</span><span>{c ? px(asset, c.high24h) : <Skel />}</span></div>
                <div className="stat hide-s"><span>24h low</span><span>{c ? px(asset, c.low24h) : <Skel />}</span></div>
                <div className="stat hide-s"><span>24h vol</span><span>{c ? compact(c.volume24h) : <Skel />}</span></div>
                <div className="stat hide-s"><span title="Realized volatility, 7 days">Vol 7d</span><span>{(m.vol * 100).toFixed(0)}%</span></div>
                {chain ? (
                  <div className="stat hide-s"><span title="The price the program uses: Pyth, verified on-chain">Pyth oracle</span><span>{oracle ? (ready ? `${oracleAge}s old` : "Stale") : "Connecting"}</span></div>
                ) : (
                  <div className="stat hide-s"><span>Paper price feed</span><span>{m.ready && quoteSource ? MARKET_SOURCE_LABELS[quoteSource] : m.price > 0 ? "Delayed" : "Connecting"}</span></div>
                )}
                </>)}
              </div>
              <Slide className="seg">
                {tfs.map((t) => (
                  <button key={t.g} type="button" aria-pressed={timeframe === t.g} onClick={() => setTimeframe(t.g)} title={t.g === autoTf ? "Matches the time left to settle" : undefined}>
                    {t.label}
                  </button>
                ))}
              </Slide>
              <Slide className="seg">
                {(["candle", "line"] as const).map((m) => (
                  <button key={m} type="button" aria-pressed={chartMode === m} onClick={() => setChartMode(m)}>{m === "candle" ? "Candles" : "Line"}</button>
                ))}
              </Slide>
              {(chain || sim) && (
                <Slide className="seg">
                  {(["chart", "live"] as const).map((v) => (
                    <button key={v} type="button" aria-pressed={chartView === v} onClick={() => setChartView(v)}>{v === "chart" ? "Chart" : "Live"}</button>
                  ))}
                </Slide>
              )}
            </div>
            {sim && (
              <div className="sim-banner" role="status">
                <b>{activeScen.title}</b>
                <span>{activeScen.blurb}</span>
                <span className="num">Next: {nextScen.title} in {countdown(scenLeft)}</span>
                <small>Simulated price on devnet. Positions, payouts and settlement are real on-chain.</small>
              </div>
            )}
            {sim && (
              <div className="sim-controls">
                <Slide className="seg">
                  {simList.map((x) => (
                    <button key={x.id} type="button" aria-pressed={x.id === activeScen.id} disabled={simBusy || !simControl.state} onClick={() => startScenario(x.id)} title={x.blurb}>
                      {x.title}
                    </button>
                  ))}
                </Slide>
                <small className="muted">{simControl.state ? "Scenarios move the shared devnet sim price for everyone." : "Scenario controls are offline; the schedule runs on its own."}</small>
              </div>
            )}
            <div className="chart-box">
              {chartView === "live" && (chain || sim) ? (
                <LiveChart
                  asset={asset}
                  ticks={ticks}
                  granularity={Math.min(timeframe, 60)}
                  mode={chartMode}
                  windowSecs={Math.min(3600, Math.max(30, Math.round(secondsLeft * 1.25)))}
                  reference={mine ? { value: mineBe, label: "Breakeven" } : show ? { value: q.breakeven, label: "Breakeven" } : undefined}
                />
              ) : (
                <PriceChart asset={asset} granularity={timeframe} levels={levels} segments={segments} viewFrom={viewFrom} viewTo={viewTo} ticks={ticks} mode={chartMode} />
              )}
              {show && (
                <div className="chart-legend">
                  <span title="Where a normal perp at this leverage gets liquidated. Pango ignores it."><i style={{ color: "var(--warn)" }} />Perp liq {px(asset, liq)} ({pct(liq / q.S - 1, 1)})</span>
                  <span><i style={{ color: "var(--down)" }} />Floor {px(asset, q.floor)} ({pct(q.floor / q.S - 1, 1)})</span>
                  <span><i style={{ color: "var(--up)" }} />Cap {px(asset, q.cap)} ({pct(q.cap / q.S - 1, 1)})</span>
                </div>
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
          <div className="fh"><h2>Open position</h2><span className="chip acc" title="Nothing closes your trade before expiry, but the stake can still go to 0">No liquidation · stake can go to 0</span></div>
          <div className="form">
            {chain && (
              <div className="field">
                <div className="field-top"><span>Pay with</span><span>Devnet dollars</span></div>
                <Slide className="seg">
                  {(["pangoUsd", "circleUsdc"] as const).map((d) => (
                    <button key={d} aria-pressed={chain.dollar === d} onClick={() => chain.setDollar(d)}>{DOLLAR_LABEL[d]}</button>
                  ))}
                </Slide>
              </div>
            )}
            <Slide className="side">
              <button className="l" aria-pressed={side === "long"} onClick={() => setSide("long")}><ArrowIcon dir="up" />Long</button>
              <button className="s" aria-pressed={side === "short"} onClick={() => setSide("short")}><ArrowIcon dir="down" />Short</button>
            </Slide>

            <div className="field">
              <div className="field-top"><label htmlFor="collateral">You pay (max loss)</label><span>Balance <span className="num">{num(balance)}</span></span></div>
              <div className="inp"><input id="collateral" inputMode="decimal" autoComplete="off" placeholder="0" value={raw} onChange={(e) => setRaw(e.target.value)} /><span className="unit">{unit}</span><button className="max" onClick={() => setRaw(String(maxAmt))} disabled={!(balance > 0)}>Max</button></div>
              <div className="quick">
                {QUICK.map((v) => <button key={v} aria-pressed={collateral === v} onClick={() => setRaw(String(v))}>{v}</button>)}
              </div>
              {chain && (
                <button className="details-toggle" onClick={getFunds}>
                  {chain.dollar === "pangoUsd" ? "Get 1,000 pangoUSD + devnet SOL" : "Get devnet USDC from Circle ↗"}
                </button>
              )}
            </div>

            <div className="field">
              <div className="field-top"><span id="lev-label">Leverage</span><span>2x to {maxLev}x</span></div>
              <LeverageSlider value={lev} max={maxLev} onChange={setLev} />
            </div>

            <div className="field">
              <div className="field-top"><span>Settles in</span><span className="num">{settleAt(now, days)} UTC</span></div>
              <Slide className="dur">
                {durations.map((d) => (
                  <button key={d.label} aria-pressed={days === d.days} onClick={() => pickDuration(d.days)}>{d.label}</button>
                ))}
              </Slide>
            </div>

            <div className="summary">
              <div><span>Max loss (100% of stake)</span><b className="num down">{signedUsd(-Math.max(collateral, 0))}</b></div>
              <div><span>Max profit (capped)</span><b className="num up">{signedUsd(show ? q.maxProfit : 0)}</b></div>
              <div><span>Profit if {assetLabel(asset)} {side === "long" ? "above" : "below"} at expiry</span><b className="num">{ready ? px(asset, q.breakeven) : <Skel />}</b></div>
              <div><span>Worth $0 if {side === "long" ? "below" : "above"}</span><b className="num">{ready ? px(asset, q.floor) : <Skel />}</b></div>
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
                      <p className="num">{assetLabel(asset)} {side === "long" ? "Long" : "Short"} {lev}x · {usd(collateral, 0)} · {durLabel(days)}</p>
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
                      {v && <div><span>Vault can still take ({side})</span><span>{usd(v.room[side])} max payout</span></div>}
                      <div><span>Pricing vol ({chain ? "vault" : "7d realized"} +{Math.round((volMarkup(days) - 1) * 100)}%)</span><span>{(vol * volMarkup(days) * 100).toFixed(0)}%</span></div>
                    </div>
                    <div className="note">
                      <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M8 1.5 2.5 3.8v3.9c0 3.2 2.3 6 5.5 6.8 3.2-.8 5.5-3.6 5.5-6.8V3.8L8 1.5Z" stroke="currentColor" strokeWidth="1.4" strokeLinejoin="round" /><path d="m5.6 8 1.7 1.7 3.2-3.4" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></svg>
                      <span>Price can wick through your floor and the position stays open. Only the oracle price at expiry counts, and below the floor at expiry the stake is worth $0.</span>
                    </div>
                  </div>
                  <div className="dlg-foot">
                    <button className="cta" onClick={() => { setDetails(false); void submit(); }} disabled={disabled}>{cta}</button>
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
