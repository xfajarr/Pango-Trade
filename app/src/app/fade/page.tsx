"use client";

import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { readPangoStorage } from "@/lib/storage";
import { createPortal } from "react-dom";
import { useWalletModal } from "@solana/wallet-adapter-react-ui";
import { TokenLogo } from "@/components/TokenLogo";
import { DotGlow } from "@/components/DotGlow";
import { Skel } from "@/components/Skel";
import { PriceChart, type ChartLevel, type ChartMark } from "@/components/PriceChart";
import { Slide } from "@/components/Slide";
import { useToast } from "@/components/Toasts";
import { useMarket } from "@/state/market";
import { fadeTerms, usePango } from "@/state/pango";
import { YEAR_MS, probAbove, spreadValue, type Asset, type Side } from "@/lib/pricing";
import { durLabel } from "@/lib/durations";
import { countdown, num, pct, px, shortAddr, shortDate, signedUsd, usd, utcTime, assetLabel } from "@/lib/format";
import { simBook } from "@/lib/sim";
import type { BookPosition } from "@/lib/types";
import { TxLink } from "@/components/TxLink";
import { DOLLAR_LABEL } from "@/state/context";

const SHARES = [0.25, 0.5, 0.75, 1];
const SIM_TFS = [
  { label: "5s", g: 5 },
  { label: "15s", g: 15 },
  { label: "1m", g: 60 },
];

const TFS = [
  { label: "1m", g: 60 },
  { label: "5m", g: 300 },
  { label: "15m", g: 900 },
  { label: "1h", g: 3600 },
];


/** Height + fade transition for a table detail row: mounts closed, opens next frame, reports when fully closed. */
function Expand({ open, onClosed, children, flush = false }: { open: boolean; onClosed: () => void; children: React.ReactNode; flush?: boolean }) {
  const [on, setOn] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (open) {
      el.current?.getBoundingClientRect(); // flush the closed style so the open state transitions
      setOn(true);
      return;
    }
    setOn(false);
    const t = setTimeout(onClosed, 420); // fallback when transitions are off
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  return (
    <div ref={el} className={`expand ${on ? "on" : ""}`} onTransitionEnd={(e) => { if (e.target === e.currentTarget && e.propertyName === "grid-template-rows" && !open) onClosed(); }}>
      <div className="expand-in"><div className={`expand-body${flush ? " flush" : ""}`}>{children}</div></div>
    </div>
  );
}

/** Chart and key levels for one position, from the fader's point of view. */
function PositionDetail({ p, line }: { p: BookPosition; line: number }) {
  const { assets, now, simTicks } = useMarket();
  const tfs = p.asset === "SIM" ? SIM_TFS : TFS;
  const lineKey = Math.round(line * 100);
  const levels = useMemo<ChartLevel[]>(() => {
    // floor is always in view; the cap only when it's not far enough to squash the candles
    const capNear = Math.abs(p.cap - p.entry) <= 1.5 * Math.abs(p.floor - p.entry);
    return [
      { price: p.entry, color: "#8a8f98", title: "Entry", fit: true },
      { price: p.floor, color: "#34d399", title: "Your max win", fit: true },
      { price: p.cap, color: "#f8607a", title: "Your max loss", fit: capNear },
      { price: line, color: "#e8eaed", title: "You win", solid: true, fit: true },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.id, lineKey]);
  const marks = useMemo<ChartMark[]>(() => [{ time: p.opened, text: "Opened", color: "#e8eaed" }], [p.opened]);
  const [gran, setGran] = useState(p.asset === "SIM" ? 5 : p.days <= 1 / 24 ? 60 : p.days <= 4 / 24 ? 300 : 900);
  const [full, setFull] = useState(false);
  const a = assets[p.asset];

  useEffect(() => {
    if (!full) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setFull(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [full]);

  const tf = (
    <Slide className="seg">
      {tfs.map((x) => <button key={x.g} aria-pressed={gran === x.g} onClick={() => setGran(x.g)}>{x.label}</button>)}
    </Slide>
  );
  const legend = (
    <div className="chart-legend">
      <span><i style={{ color: "#e8eaed", borderTopStyle: "solid" }} />You win {p.side === "long" ? "below" : "above"} {px(p.asset, line)}</span>
      <span><i style={{ color: "var(--up)" }} />Your max win at {px(p.asset, p.floor)}</span>
      <span><i style={{ color: "var(--down)" }} />Your max loss at {px(p.asset, p.cap)}</span>
    </div>
  );
  return (
    <>
      <div className="detail-top">
      <div className="detail-stats mkt-stats">
        <div className="stat"><span>Entry</span><span>{px(p.asset, p.entry)}</span></div>
        <div className="stat"><span>Now</span><span>{a.ready ? px(p.asset, a.price) : <Skel />}</span></div>
        <div className="stat"><span>Your max win at</span><span className="up">{px(p.asset, p.floor)}</span></div>
        <div className="stat"><span>Your max loss at</span><span className="down">{px(p.asset, p.cap)}</span></div>
        <div className="stat"><span>Opened</span><span>{new Date(p.opened).getUTCDate() !== new Date(now).getUTCDate() ? `${shortDate(p.opened)} · ` : ""}{utcTime(p.opened)}</span></div>
        <div className="stat"><span>Settles</span><span>{utcTime(p.expiry)}</span></div>
      </div>
      <div className="detail-tools">
        {tf}
        <button className="btn icon-btn" onClick={() => setFull(true)} aria-label="Open full chart" title="Full chart">
          <svg width="15" height="15" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
        </button>
      </div>
      </div>
      <div className="chart-box fade-chart">
        <PriceChart asset={p.asset} granularity={gran} levels={levels} marks={marks} fit ticks={p.asset === "SIM" ? simTicks : undefined} />
      </div>
      {full && createPortal(
        <div className="modal" onClick={(e) => e.target === e.currentTarget && setFull(false)}>
          <div className="dlg chart-dlg" role="dialog" aria-modal="true" aria-label="Full chart">
            <div className="dlg-head">
              <div className="mkt-name">
                <TokenLogo asset={p.asset} size={28} />
                <div>
                  <h3>{shortAddr(p.wallet)} · {p.side === "long" ? "Long" : "Short"} {assetLabel(p.asset)} {p.lev}x</h3>
                  <span className="dim num" style={{ fontSize: 13 }}>{usd(p.collateral, 0)} in · entry {px(p.asset, p.entry)} · settles {utcTime(p.expiry)}</span>
                </div>
              </div>
              <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
                {tf}
                <button className="dlg-x" onClick={() => setFull(false)} aria-label="Close">
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                </button>
              </div>
            </div>
            <div className="chart-box chart-full">
              <PriceChart asset={p.asset} granularity={gran} levels={levels} marks={marks} fit ticks={p.asset === "SIM" ? simTicks : undefined} />
              {legend}
            </div>
          </div>
        </div>,
        document.body,
      )}
    </>
  );
}

export default function FadePage() {
  const t = usePango();
  const { assets, now, priceAt } = useMarket();
  const { setVisible } = useWalletModal();
  const toast = useToast();
  const [real, setReal] = useState<BookPosition[]>([]);
  const [asset, setAsset] = useState<"all" | Asset>("all");
  const [side, setSide] = useState<"all" | Side>("all");
  const [sel, setSel] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [view, setView] = useState<"list" | "grid">("list");
  const [slipOpen, setSlipOpen] = useState(true);
  const [detailId, setDetailId] = useState<string | null>(null);
  useEffect(() => {
    if (!detailId) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setDetailId(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [detailId]);
  useEffect(() => {
    try {
      const v = readPangoStorage(localStorage, "fade-view");
      if (window.matchMedia("(max-width: 760px)").matches) setView("grid"); // the table doesn't fit a phone
      else if (v === "grid" || v === "list") setView(v);
    } catch {
    }
  }, []);
  const pickView = (v: "list" | "grid") => {
    setView(v);
    try {
      localStorage.setItem("pango:fade-view", v);
    } catch {
    }
  };
  const [closing, setClosing] = useState<string | null>(null);
  const toggle = (id: string) => {
    if (expanded) setClosing(expanded);
    setExpanded(expanded === id ? null : id);
  };
  const [raw, setRaw] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const chain = t.chain;
  const unit = chain ? DOLLAR_LABEL[chain.dollar] : "USDC";
  const spotOf = (a: Asset) => chain?.oracle[a]?.price ?? assets[a].price;
  const volOf = (a: Asset) => chain?.vault?.vol[a] ?? assets[a].vol;

  useEffect(() => {
    if (chain) return; // the chain provider reads the book itself
    let alive = true;
    const pull = () => fetch("/api/book").then((r) => r.json()).then((b: { book: BookPosition[] }) => alive && setReal(b.book)).catch(() => {});
    pull();
    const id = setInterval(pull, 10e3);
    return () => { alive = false; clearInterval(id); };
  }, [chain]);

  // real positions first, then paper bots; your own fills count toward what's taken
  const minute = Math.floor(now / 60e3);
  const book = useMemo(() => {
    const mine: Record<string, number> = {};
    for (const f of t.fills) mine[f.posId] = (mine[f.posId] ?? 0) + f.frac;
    const all = chain ? chain.book : [...real.filter((p) => p.wallet !== t.owner), ...simBook(now, assets, priceAt)];
    return all
      .filter((p) => p.expiry - now > 60e3)
      .map((p) => ({ ...p, filled: Math.min(1, p.filled + (p.sim || t.demo ? mine[p.id] ?? 0 : 0)) }))
      .sort((a, b) => a.expiry - b.expiry);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [real, chain?.book, t.fills, t.owner, t.demo, minute, assets.SOL.ready, assets.BTC.ready, priceAt]);

  const terms = (p: BookPosition, frac: number) => fadeTerms(p, frac, spotOf(p.asset), volOf(p.asset), now);
  const live = (p: BookPosition) => {
    const a = assets[p.asset];
    const S = spotOf(p.asset);
    const ok = S > 0 && (a.ready || !!chain?.oracle[p.asset]);
    const T = Math.max((p.expiry - now) / YEAR_MS, 0);
    const value = ok ? p.q * spreadValue(p.side, S, p.floor, p.cap, T, volOf(p.asset)) : p.collateral;
    const { line } = terms(p, 1);
    const up = ok ? probAbove(S, line, p.expiry - now, volOf(p.asset)) : 0.5;
    return { pnl: value - p.collateral, win: p.side === "long" ? 1 - up : up, line };
  };

  const rows = book.filter((p) => (asset === "all" || p.asset === asset) && (side === "all" || p.side === side));
  const open = book.filter((p) => p.filled < 0.999);
  const cur = book.find((p) => p.id === sel) ?? open[0];
  const left = cur ? 1 - cur.filled : 0;
  const full = cur ? terms(cur, 1).stake : 0;
  const stake = parseFloat(raw.replace(/,/g, "")) || 0;
  const frac = full > 0 ? stake / full : 0;
  const slip = cur ? terms(cur, frac) : { stake: 0, premium: 0, maxPayout: 0, line: 0 };
  const L = cur ? live(cur) : null;
  const maxStake = cur ? Math.min(full * left, t.balance) : 0;

  const pick = (p: BookPosition) => {
    setSel(p.id);
    setSlipOpen(true);
    setRaw(String(Math.floor(Math.min(terms(p, 1).stake * (1 - p.filled) * 0.5, t.balance) * 100) / 100));
  };

  let cta = cur ? `Fade for ${usd(stake)}` : "Pick a position";
  let disabled = !cur;
  if (cur && !(stake > 0)) { cta = "Enter an amount"; disabled = true; }
  else if (cur && frac > left + 1e-9) { cta = `Only ${usd(full * left)} left to take`; disabled = true; }
  else if (cur && t.owner && stake > t.balance) { cta = `Not enough ${unit}`; disabled = true; }
  if (busy === "fade") { cta = "Confirm in your wallet…"; disabled = true; }

  const submit = async () => {
    if (!cur) return;
    if (!t.owner) { toast("Connect a wallet to fade this trade", "Your slip stays as it is."); return setVisible(true); }
    setBusy("fade");
    const res = await t.fade(cur, frac).finally(() => setBusy(null));
    if (!res.ok) return toast(res.error, undefined, "down");
    const r = res.value;
    toast(`You're fading ${shortAddr(cur.wallet)}`, <TxLink sig={res.sig} />, "acc", {
      label: `Fading ${shortAddr(cur.wallet)}`,
      value: usd(r.stake),
      pct: "locked",
      left: `${assetLabel(cur.asset)} ${cur.side} ${cur.lev}x · win if ${cur.side === "long" ? "below" : "above"} ${px(cur.asset, L!.line)}`,
      right: `Up to +${usd(r.premium)}`,
    });
    setRaw("");
  };

  const fills = t.fills;
  const atRisk = fills.reduce((a, f) => a + f.stake, 0);
  const bookPnl = fills.reduce((a, f) => a + t.fillValue(f) - f.stake, 0);
  const ready = assets.SOL.ready && assets.BTC.ready;
  const available = ready ? open.reduce((a, p) => a + terms(p, 1 - p.filled).premium, 0) : 0;

  return (
    <div className="page">
      <div className={`bets${slipOpen ? "" : " slip-closed"}`}>
        <div className="col">
          <div className="metrics">
            <div className="frame metric">
              <span className="metric-k">Premium up for grabs</span>
              <div className="metric-v">
                <b className="num">{usd(available, 0)}</b>
                <span className="metric-badge num" title="Positions still open to fade">{open.length} open</span>
              </div>
            </div>
            <div className="frame metric">
              <span className="metric-k">Your stake at risk</span>
              <div className="metric-v">
                <b className="num">{usd(atRisk)}</b>
                <span className="metric-badge num" title="Trades you faded">{fills.length} {fills.length === 1 ? "fade" : "fades"}</span>
              </div>
            </div>
            <div className="frame metric">
              <span className="metric-k">Your fade PnL</span>
              <div className="metric-v">
                <b className={`num ${bookPnl >= 0 ? "up" : "down"}`}>{signedUsd(bookPnl)}</b>
                <span className="metric-badge num" title="Live PnL as a share of your stake, at today's fair value">{pct(atRisk > 0 ? bookPnl / atRisk : 0, 1)}</span>
              </div>
            </div>
          </div>
        <div className="frame">
          <div className="fh">
            <div>
              <h2>Trades you can fade</h2>
              {t.positions.length > 0 && <p className="fade-hint">Your own positions aren&apos;t listed — you can&apos;t fade your own trade.</p>}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Slide className="seg">{(["all", "SOL", "BTC", "ETH", "SIM"] as const).map((f) => <button key={f} aria-pressed={asset === f} onClick={() => setAsset(f)}>{f === "all" ? "All" : assetLabel(f)}</button>)}</Slide>
              <Slide className="seg">{(["all", "long", "short"] as const).map((f) => <button key={f} aria-pressed={side === f} onClick={() => setSide(f)}>{f === "all" ? "Both" : f === "long" ? "Longs" : "Shorts"}</button>)}</Slide>
              <Slide className="seg view-seg" role="group" aria-label="View">
                <button aria-pressed={view === "list"} onClick={() => pickView("list")} aria-label="List view" title="List">
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M2.5 4h11M2.5 8h11M2.5 12h11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" /></svg>
                </button>
                <button aria-pressed={view === "grid"} onClick={() => pickView("grid")} aria-label="Grid view" title="Grid">
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.5"><rect x="2.5" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="9" y="2.5" width="4.5" height="4.5" rx="1" /><rect x="2.5" y="9" width="4.5" height="4.5" rx="1" /><rect x="9" y="9" width="4.5" height="4.5" rx="1" /></svg>
                </button>
              </Slide>
            </div>
          </div>
          {rows.length && view === "grid" ? (
            <div className="book-grid">
              {rows.map((p) => {
                const l = live(p);
                const full = p.filled >= 0.999;
                const tone = l.pnl > 0 ? "up" : l.pnl < 0 ? "down" : "";
                return (
                  <article key={p.id} className="book-card" data-selected={cur?.id === p.id} onClick={() => !full && pick(p)}>
                    <div className="bc-top">
                      <span className="bc-trader num">{shortAddr(p.wallet)}{p.sim && <span className="chip muted-chip">Paper</span>}</span>
                      <span className="num dim" style={{ fontSize: 12 }}>{countdown(p.expiry - now)}</span>
                    </div>
                    <div className="bc-pos">
                      <TokenLogo asset={p.asset} size={28} />
                      <div className="cell2">
                        <span className="cell2-top"><b>{assetLabel(p.asset)}</b><span className={`chip ${p.side === "long" ? "up" : "down"}`}>{p.side === "long" ? "Long" : "Short"} {p.lev}x</span></span>
                        <span className="num dim" style={{ fontSize: 12 }}>{usd(p.collateral, 0)} in · {durLabel(p.days)}</span>
                      </div>
                    </div>
                    <div className="bc-stats">
                      <div><span>You win if</span><b className="num">{p.side === "long" ? "Below" : "Above"} {px(p.asset, l.line)}</b></div>
                      <div><span>Win up to</span><b className="num up">{usd(full ? 0 : terms(p, 1 - p.filled).premium)}</b></div>
                      <div><span>Their PnL</span><b className={`num ${tone}`}>{signedUsd(l.pnl)}</b></div>
                      <div><span>Taken</span><b className="num"><span className="taken"><i style={{ width: `${p.filled * 100}%` }} /></span>{Math.round(p.filled * 100)}%</b></div>
                    </div>
                    <div className="bc-actions">
                      <button className="bc-details" onClick={(e) => { e.stopPropagation(); setDetailId(p.id); }}>Details</button>
                      <button className="btn fade-btn" disabled={full} onClick={(e) => { e.stopPropagation(); pick(p); }}>{full ? "Full" : cur?.id === p.id ? "In your slip" : "Fade"}</button>
                    </div>
                  </article>
                );
              })}
            </div>
          ) : rows.length ? (
            <div className="tbl-wrap">
              <table className="pos-table book">
                <thead>
                  <tr>
                    <th>Trader</th>
                    <th>Position</th>
                    <th className="r">Their PnL</th>
                    <th className="r">You win if</th>
                    <th className="r">Win up to</th>
                    <th className="r">Taken</th>
                    <th className="r">Settles in</th>
                    <th className="r" />
                    <th className="chev-col" aria-label="Details" />
                  </tr>
                </thead>
                <tbody>
                  {rows.map((p) => {
                    const l = live(p);
                    const full = p.filled >= 0.999;
                    const isOpen = expanded === p.id;
                    const hasDetail = isOpen || closing === p.id;
                    return (
                      <Fragment key={p.id}>
                      <tr data-selected={cur?.id === p.id} data-open={isOpen} data-detail={hasDetail} aria-expanded={isOpen} onClick={() => { toggle(p.id); if (!full) pick(p); }} style={{ cursor: "pointer" }}>
                        <td>
                          <span className="num">{shortAddr(p.wallet)}</span>
                          {p.sim && <span className="chip muted-chip" title="Paper bot that keeps the book stocked on devnet">Paper</span>}
                        </td>
                        <td>
                          <div className="mkt-name">
                            <TokenLogo asset={p.asset} size={24} />
                            <span className={`chip ${p.side === "long" ? "up" : "down"}`}>{p.side === "long" ? "Long" : "Short"} {p.lev}x</span>
                            <span className="num dim" style={{ fontSize: 12 }}>{usd(p.collateral, 0)} · {durLabel(p.days)}</span>
                          </div>
                        </td>
                        <td className={`r num ${l.pnl >= 0 ? "up" : "down"}`}>{signedUsd(l.pnl)}</td>
                        <td className="r num">{p.side === "long" ? "Below" : "Above"} {px(p.asset, l.line)}</td>
                        <td className="r num up">{usd(full ? 0 : terms(p, 1 - p.filled).premium)}</td>
                        <td className="r">
                          <div className="taken"><i style={{ width: `${p.filled * 100}%` }} /></div>
                          <span className="num dim" style={{ fontSize: 12 }}>{Math.round(p.filled * 100)}%</span>
                        </td>
                        <td className="r num">{countdown(p.expiry - now)}</td>
                        <td className="r">
                          <button className="btn fade-btn" disabled={full} onClick={(e) => { e.stopPropagation(); pick(p); }}>{full ? "Full" : "Fade"}</button>
                        </td>
                        <td className="chev-col"><svg className="chev" width="14" height="14" viewBox="0 0 16 16" aria-hidden="true"><path d="M6 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg></td>
                      </tr>
                      {hasDetail && (
                        <tr className="row-detail">
                          <td colSpan={9}>
                            <Expand open={isOpen} onClosed={() => setClosing((c) => (c === p.id ? null : c))}>
                              <PositionDetail p={p} line={l.line} />
                            </Expand>
                          </td>
                        </tr>
                      )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="empty"><b>Nothing to fade here</b><span>New positions show up as traders open them.</span></div>
          )}
        </div>
        </div>

        <aside className="frame slip" aria-label="Fade slip">
          {!slipOpen ? (
            <button className="slip-rail" onClick={() => setSlipOpen(true)} aria-expanded={false} aria-controls="fade-slip-body" aria-label="Open the fade slip" title="Take the other side">
              <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2.5" y="3" width="13" height="12" rx="2.5" /><path d="M11 3v12" /><path d="M7.5 7L5.5 9l2 2" /></svg>
            </button>
          ) : (
          <div id="fade-slip-body" className="slip-body">
          <div className="fh">
            <h2>Take the other side</h2>
            <span className="slip-head-r">
              {cur && <span className="num muted">{countdown(cur.expiry - now)}</span>}
              <button className="slip-x" onClick={() => setSlipOpen(false)} aria-expanded={true} aria-controls="fade-slip-body" aria-label="Collapse the fade slip" title="Collapse">
                <svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="2.5" y="3" width="13" height="12" rx="2.5" /><path d="M11 3v12" /><path d="M5.5 7l2 2-2 2" /></svg>
              </button>
            </span>
          </div>
          {cur && L ? (
            <div className="form">
              <div className="mkt-name">
                <TokenLogo asset={cur.asset} size={32} />
                <div>
                  <h3>{shortAddr(cur.wallet)} is {cur.side} {assetLabel(cur.asset)} {cur.lev}x</h3>
                  <span className="dim" style={{ fontSize: 13 }}>{usd(cur.collateral, 0)} in · settles {utcTime(cur.expiry)}</span>
                </div>
              </div>
              <div className="fade-line">
                <div>
                  <span>You win if {assetLabel(cur.asset)} ends {cur.side === "long" ? "below" : "above"}</span>
                  <b className="num">{px(cur.asset, L.line)}</b>
                </div>
                <div className="r">
                  <span>{assetLabel(cur.asset)} now</span>
                  <b className="num">{assets[cur.asset].ready ? px(cur.asset, assets[cur.asset].price) : <Skel />}</b>
                  {assets[cur.asset].ready && (() => {
                    const S = assets[cur.asset].price;
                    const winning = cur.side === "long" ? S < L.line : S > L.line;
                    const gap = Math.abs(S / L.line - 1);
                    return <em className={`num ${winning ? "up" : ""}`}>{gap < 0.0005 ? "At the line" : winning ? `${(gap * 100).toFixed(2)}% in your favour` : `${(gap * 100).toFixed(2)}% to go`}</em>;
                  })()}
                </div>
              </div>
              <div className="field">
                <div className="field-top"><label htmlFor="fadeAmt">You lock</label><span>Balance <span className="num">{num(t.balance)}</span></span></div>
                <div className="inp">
                  <input id="fadeAmt" inputMode="decimal" autoComplete="off" placeholder="0" value={raw} onChange={(e) => setRaw(e.target.value)} />
                  <span className="unit">{unit}</span>
                  <button className="max" onClick={() => setRaw(String(Math.floor(maxStake * 100) / 100))} disabled={!(maxStake > 0)}>Max</button>
                </div>
                <div className="quick">
                  {SHARES.map((s) => {
                    const v = Math.floor(Math.min(full * left * s, t.balance) * 100) / 100;
                    return <button key={s} aria-pressed={Math.abs(stake - v) < 0.01 && v > 0} onClick={() => setRaw(String(v))}>{s * 100}%</button>;
                  })}
                </div>
              </div>
              <div className="summary">
                <div><span>You win at most</span><b className="num up">{signedUsd(stake > 0 ? slip.premium : 0)}</b></div>
                <div><span>You lose at most</span><b className="num">{usd(stake > 0 ? slip.stake : 0)}</b></div>
                <div><span>Win chance</span><b className="num">{Math.round(L.win * 100)}%</b></div>
                <div><span>Share of their trade</span><b className="num">{pct(stake > 0 ? frac : 0, 1).replace("+", "")}</b></div>
              </div>
              <button className="cta" onClick={submit} disabled={disabled}>{cta}</button>
            </div>
          ) : (
            <div className="empty dot-host"><DotGlow origin={[0.5, 0.45]} reach={0.6} /><b>Pick a trade to fade</b><span>Tap Fade on any open position.</span></div>
          )}
          </div>
          )}
        </aside>
      </div>

      <div className="frame">
        <div className="fh"><h2>Your fades</h2><span className="num muted">{fills.length} open</span></div>
        {fills.length ? (
          <div className="tbl-wrap">
            <table className="pos-table">
              <thead>
                <tr>
                  <th>You faded</th>
                  <th className="r">You win if</th>
                  <th className="r">Locked</th>
                  <th className="r">Value now</th>
                  <th className="r">PnL</th>
                  <th className="r">Settles in</th>
                  {chain && <th className="r" aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {fills.map((f) => {
                  const v = t.fillValue(f);
                  const line = f.line;
                  return (
                    <tr key={f.id}>
                      <td>
                        <div className="mkt-name">
                          <TokenLogo asset={f.asset} size={24} />
                          <span className="num">{shortAddr(f.wallet)}</span>
                          <span className={`chip ${f.side === "long" ? "up" : "down"}`}>{f.side === "long" ? "Long" : "Short"} {f.lev}x</span>
                        </div>
                      </td>
                      <td className="r num">{f.side === "long" ? "Below" : "Above"} {px(f.asset, line)}</td>
                      <td className="r num">{usd(f.stake)}</td>
                      <td className="r num">{usd(v)}</td>
                      <td className={`r num ${v - f.stake >= 0 ? "up" : "down"}`}>{signedUsd(v - f.stake)}</td>
                      <td className="r num">{f.claimable ? "Settled" : now >= f.expiry ? "Settling…" : countdown(f.expiry - now)}</td>
                      {chain && (
                        <td className="r">
                          <button
                            className="btn"
                            disabled={!f.claimable || busy !== null}
                            title={f.claimable ? "Pays your share now. The keeper also claims automatically." : "Claimable once the position settles"}
                            onClick={async () => {
                              setBusy(f.id);
                              const r = await chain.claim(f.id).finally(() => setBusy(null));
                              toast(r.ok ? `Claimed ${usd(r.value)}` : r.error, r.ok ? <TxLink sig={r.sig} /> : undefined, r.ok ? "up" : "down");
                            }}
                          >
                            {busy === f.id ? "Confirm…" : "Claim"}
                          </button>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="empty"><b>No fades yet</b><span>Positions you take the other side of show up here until they settle.</span></div>
        )}
      </div>
      {detailId && (() => {
        const p = book.find((x) => x.id === detailId);
        if (!p) return null;
        const l = live(p);
        return createPortal(
          <div className="modal" onClick={(e) => e.target === e.currentTarget && setDetailId(null)}>
            <div className="dlg chart-dlg" role="dialog" aria-modal="true" aria-label="Position details">
              <div className="dlg-head">
                <div className="mkt-name">
                  <TokenLogo asset={p.asset} size={28} />
                  <div>
                    <h3>{shortAddr(p.wallet)} · {p.side === "long" ? "Long" : "Short"} {assetLabel(p.asset)} {p.lev}x</h3>
                    <span className="dim num" style={{ fontSize: 13 }}>{usd(p.collateral, 0)} in · settles in {countdown(p.expiry - now)}</span>
                  </div>
                </div>
                <button className="dlg-x" onClick={() => setDetailId(null)} aria-label="Close">
                  <svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                </button>
              </div>
              <div className="dlg-body detail-dlg-body">
                <PositionDetail p={p} line={l.line} />
              </div>
              <div className="dlg-foot">
                <button className="cta" disabled={p.filled >= 0.999} onClick={() => { pick(p); setDetailId(null); }}>{p.filled >= 0.999 ? "Fully taken" : "Fade this trade"}</button>
              </div>
            </div>
          </div>,
          document.body,
        );
      })()}
    </div>
  );
}
