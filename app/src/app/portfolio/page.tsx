"use client";
import { durLabel } from "@/lib/durations";

import { useState } from "react";
import { TokenLogo } from "@/components/TokenLogo";
import { PositionsTable } from "@/components/PositionsTable";
import { useToast } from "@/components/Toasts";
import { START_BALANCE, usePango } from "@/state/pango";
import { DOLLAR_LABEL } from "@/state/context";
import { TxLink } from "@/components/TxLink";
import { pct, shortAddr, shortDate, signedUsd, usd } from "@/lib/format";
import { userStats } from "@/lib/stats";
import type { HistoryItem } from "@/lib/types";
import { Slide } from "@/components/Slide";

/**
 * Realized equity as a step line (it only moves when a trade closes), split at the starting balance:
 * green above, red below, with a dashed start line and a dot per trade.
 */
/**
 * Realized equity as a step line (it only moves when a trade closes), split at the starting balance:
 * green above, red below, grey while flat on it. Hover anywhere to read the trade at that step.
 */
function EquityCurve({ history }: { history: HistoryItem[] }) {
  const [hover, setHover] = useState<number | null>(null);
  const trades = [...history].reverse();
  const pts = trades.reduce<number[]>((acc, h) => [...acc, acc[acc.length - 1] + h.pnl], [START_BALANCE]);
  const W = 800, H = 220, pl = 4, pr = 64, pt = 16, pb = 26;
  if (pts.length < 2)
    return <div className="empty" style={{ height: H, alignContent: "center" }}><b>No closed trades yet</b><span>Your realized equity curve starts with your first closed or settled trade.</span></div>;
  const min = Math.min(...pts), max = Math.max(...pts);
  // pad so a few dollars don't look like a crash: at least ±1% of the start balance
  const pad = Math.max((max - min) * 0.3, START_BALANCE * 0.01);
  const lo = min - pad, hi = max + pad;
  const X = (i: number) => pl + (i / (pts.length - 1)) * (W - pl - pr);
  const Y = (v: number) => pt + ((hi - v) / (hi - lo)) * (H - pt - pb);
  const base = Y(START_BALANCE);
  let line = `M${X(0).toFixed(1)},${Y(pts[0]).toFixed(1)}`;
  for (let i = 1; i < pts.length; i++) line += `H${X(i).toFixed(1)}V${Y(pts[i]).toFixed(1)}`;
  const area = `${line}V${base.toFixed(1)}H${X(0).toFixed(1)}Z`;
  const end = pts[pts.length - 1];
  const toneOf = (v: number) => (v > START_BALANCE ? "#34d399" : v < START_BALANCE ? "#f8607a" : "#8a8f98");
  const font = { fontFamily: "var(--font-mona), sans-serif", fontSize: 12 };
  const ticks = [hi - pad * 0.5, START_BALANCE, lo + pad * 0.5].filter((v, i, a) => i === 1 || Math.abs(Y(v) - base) > 22 || a.length < 2);

  // nearest step to the pointer, in viewBox units
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - r.left) / r.width) * W;
    const i = Math.round(((x - pl) / (W - pl - pr)) * (pts.length - 1));
    setHover(Math.max(0, Math.min(pts.length - 1, i)));
  };
  const h = hover !== null && hover > 0 ? trades[hover - 1] : null;
  const hv = hover !== null ? pts[hover] : end;
  const tipLeft = hover !== null ? (X(hover) / W) * 100 : 0;

  return (
    <div className="eq-wrap">
      <div className="eq-legend" aria-hidden="true">
        <span><i className="sw up" />Above start</span>
        <span><i className="sw down" />Below start</span>
        <span><i className="sw base" />Starting balance {usd(START_BALANCE, 0)}</span>
        <span><i className="dot" />Closed trade</span>
      </div>
      <div className="eq-plot">
        <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} role="img" aria-label="Realized equity by trade" onPointerMove={onMove} onPointerLeave={() => setHover(null)}>
          <defs>
            <clipPath id="eq-above"><rect x="0" y="0" width={W} height={base - 1.5} /></clipPath>
            <clipPath id="eq-below"><rect x="0" y={base + 1.5} width={W} height={H - base} /></clipPath>
            <linearGradient id="eq-up" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor="#34d399" stopOpacity=".18" /><stop offset="1" stopColor="#34d399" stopOpacity=".02" /></linearGradient>
            <linearGradient id="eq-down" x1="0" x2="0" y1="1" y2="0"><stop offset="0" stopColor="#f8607a" stopOpacity=".18" /><stop offset="1" stopColor="#f8607a" stopOpacity=".02" /></linearGradient>
          </defs>
          {ticks.map((v) => (
            <g key={v}>
              {v !== START_BALANCE && <line x1={pl} x2={W - pr} y1={Y(v)} y2={Y(v)} stroke="rgba(255,255,255,0.04)" />}
              <text x={W - pr + 10} y={Y(v) + 4} fill={v === START_BALANCE ? "#8a8f98" : "#5e626b"} style={font}>{usd(v, 0)}</text>
            </g>
          ))}
          <line x1={pl} x2={W - pr} y1={base} y2={base} stroke="#5e626b" strokeDasharray="3 4" />
          <path d={area} fill="url(#eq-up)" clipPath="url(#eq-above)" />
          <path d={area} fill="url(#eq-down)" clipPath="url(#eq-below)" />
          <path d={line} fill="none" stroke="#8a8f98" strokeWidth={2} strokeLinejoin="round" />
          <path d={line} fill="none" stroke="#34d399" strokeWidth={2} strokeLinejoin="round" clipPath="url(#eq-above)" />
          <path d={line} fill="none" stroke="#f8607a" strokeWidth={2} strokeLinejoin="round" clipPath="url(#eq-below)" />
          {pts.slice(1, -1).map((v, i) => <circle key={i} cx={X(i + 1)} cy={Y(v)} r={2.5} fill={toneOf(v)} />)}
          <circle cx={X(pts.length - 1)} cy={Y(end)} r={9} fill={toneOf(end)} opacity={0.18} />
          <circle cx={X(pts.length - 1)} cy={Y(end)} r={4} fill={toneOf(end)} stroke="#060607" strokeWidth={2} />
          {hover !== null && (
            <g pointerEvents="none">
              <line x1={X(hover)} x2={X(hover)} y1={pt} y2={H - pb} stroke="rgba(255,255,255,0.18)" strokeDasharray="2 3" />
              <circle cx={X(hover)} cy={Y(hv)} r={5} fill={toneOf(hv)} stroke="#060607" strokeWidth={2} />
            </g>
          )}
          <text x={pl} y={H - 6} fill="#5e626b" style={font}>{shortDate(trades[0].t)}</text>
          <text x={W - pr} y={H - 6} fill="#5e626b" textAnchor="end" style={font}>{trades.length} {trades.length === 1 ? "trade" : "trades"} · {shortDate(trades[trades.length - 1].t)}</text>
        </svg>
        {hover !== null && (
          <div className={`eq-tip${tipLeft > 62 ? " flip" : ""}`} style={{ left: `${tipLeft}%` }}>
            {h ? (
              <>
                <span className="eq-tip-k">{h.label}{h.days ? ` · ${durLabel(h.days)}` : ""}</span>
                <b className={`num ${h.pnl > 0 ? "up" : h.pnl < 0 ? "down" : ""}`}>{signedUsd(h.pnl)}</b>
                <span className="eq-tip-row"><span>Equity</span><span className="num">{usd(hv)}</span></span>
                <span className="eq-tip-row"><span>{h.outcome}</span><span className="num">{shortDate(h.t)} {new Date(h.t).toISOString().slice(11, 16)}</span></span>
              </>
            ) : (
              <>
                <span className="eq-tip-k">Start</span>
                <b className="num">{usd(START_BALANCE)}</b>
                <span className="eq-tip-row"><span>Paper balance before your first trade</span></span>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

function ShareCard({ h, onClose }: { h: HistoryItem; onClose: () => void }) {
  const toast = useToast();
  const roi = h.pnl / h.collateral;
  const copy = () => {
    const text = `${h.label} on Pango: ${pct(roi, 1)} (${signedUsd(h.pnl)}). Never liquidated.`;
    navigator.clipboard?.writeText(text).then(() => toast("Copied to clipboard", text), () => toast("Copy this text", text));
  };
  return (
    <div className="modal" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="share" role="dialog" aria-modal="true" aria-label="PnL card">
        <div className="share-card">
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span className="brand" style={{ fontSize: 16 }}><span>pango</span></span>
            <span className={`chip ${h.side === "long" || h.side === "up" ? "up" : "down"}`}><TokenLogo asset={h.asset} size={16} />{h.label}</span>
          </div>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 12 }}>
            <div>
              <div className="muted" style={{ fontSize: 13, marginBottom: 8 }}>Return</div>
              <div className={`roi ${roi < 0 ? "neg" : ""}`}>{pct(roi, 1)}</div>
              <div className="num" style={{ marginTop: 10, fontSize: 16 }}>{signedUsd(h.pnl)} on {usd(h.collateral, 0)}</div>
            </div>
          </div>
          <div className="muted" style={{ display: "flex", justifyContent: "space-between", fontSize: 13 }}><span>{h.outcome}</span><span>Liquidated: never</span></div>
        </div>
        <div className="share-actions">
          <button className="btn" onClick={onClose} autoFocus>Close</button>
          <button className="btn primary" onClick={copy}>Copy brag text</button>
        </div>
      </div>
    </div>
  );
}

export default function PortfolioPage() {
  const t = usePango();
  const toast = useToast();
  const [tab, setTab] = useState<"open" | "hist">("open");
  const [share, setShare] = useState<HistoryItem | null>(null);

  const openPnl = t.positions.reduce((a, p) => a + t.positionValue(p) - p.collateral, 0);
  const fadePnl = t.fills.reduce((a, f) => a + t.fillValue(f) - f.stake, 0);
  const locked = t.positions.reduce((a, p) => a + p.collateral, 0) + t.fills.reduce((a, f) => a + f.stake, 0);
  const equity = t.balance + t.positions.reduce((a, p) => a + t.positionValue(p), 0) + t.fills.reduce((a, f) => a + t.fillValue(f), 0);
  const s30 = userStats(t.history, Date.now() - 30 * 864e5);
  const all = userStats(t.history);

  return (
    <div className="page">
      <div className="tiles">
        <div className="frame tile"><span className="k">Equity</span><b>{usd(equity)}</b><small>Wallet, open positions and fades</small></div>
        <div className="frame tile"><span className="k">Open PnL</span><b className={openPnl + fadePnl >= 0 ? "up" : "down"}>{signedUsd(openPnl + fadePnl)}</b><small>{t.positions.length} positions · {t.fills.length} fades open</small></div>
        <div className="frame tile"><span className="k">Realized, 30 days</span><b className={s30.pnl >= 0 ? "up" : "down"}>{signedUsd(s30.pnl)}</b><small>{s30.trades} closed or settled</small></div>
        <div className="frame tile"><span className="k">Win rate</span><b>{Math.round((all.trades ? all.winRate : 0) * 100) + "%"}</b><small>{all.trades} trades all time</small></div>
      </div>

      <div className="pf-grid">
        <div className="col">
        <div className="frame">
          <div className="fh">
            <h2>Realized equity</h2>
            <div className="eq-head num">
              <b>{usd(START_BALANCE + all.pnl)}</b>
              <span className={all.pnl > 0 ? "up" : all.pnl < 0 ? "down" : "muted"}>{signedUsd(all.pnl)} · {pct(all.pnl / START_BALANCE, 1)}</span>
            </div>
          </div>
          <div style={{ padding: "12px 12px 8px" }}><EquityCurve history={t.history} /></div>
        </div>
        <div className="frame">
          <div className="fh">
            <Slide className="tabs">
              <button aria-pressed={tab === "open"} onClick={() => setTab("open")}>Open positions<span className="n">{t.positions.length}</span></button>
              <button aria-pressed={tab === "hist"} onClick={() => setTab("hist")}>History<span className="n">{t.history.length}</span></button>
            </Slide>
          </div>
          {tab === "open" && <PositionsTable withClose={false} />}
          {tab === "hist" && (t.history.length ? (
            <div className="tbl-wrap"><table>
              <thead><tr><th>Date</th><th>Trade</th><th className="r">Collateral</th><th className="r">PnL</th><th>Outcome</th><th /></tr></thead>
              <tbody>{t.history.map((h) => (
                <tr key={h.id + h.t}>
                  <td className="num dim">{shortDate(h.t)}</td>
                  <td><div className="mkt-name"><TokenLogo asset={h.asset} size={24} />{h.label}{h.days ? <span className="dim"> · {durLabel(h.days)}</span> : null}</div></td>
                  <td className="r num">{usd(h.collateral)}</td>
                  <td className={`r num ${h.pnl >= 0 ? "up" : "down"}`}>{signedUsd(h.pnl)}</td>
                  <td>{h.wicked ? <span className="chip acc">{h.outcome}</span> : <span className="muted">{h.outcome}</span>}</td>
                  <td className="r">{h.kind === "perp" && <button className="btn" onClick={() => setShare(h)}>Share</button>}</td>
                </tr>
              ))}</tbody>
            </table></div>
          ) : <div className="empty"><b>No history yet</b><span>Closed and settled trades show up here.</span></div>)}
        </div>
        </div>
        <div className="col">
          <div className="frame">
            <div className="form" style={{ gap: 16 }}>
              <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                <div><div className="num" style={{ fontWeight: 600, fontSize: 17 }}>{t.owner ? shortAddr(t.owner) : "Guest"}</div><div className="muted" style={{ fontSize: 13 }}>{t.owner ? "Devnet wallet" : "Connect a wallet to keep your history"}</div></div>
              </div>
              <div className="rows">
                <div><span>Best trade</span>{all.best ? <span className="up">{`${signedUsd(all.best.pnl)} · ${all.best.label}`}</span> : <span className="dim">No trades yet</span>}</div>
                <div><span>Wicks survived</span><span>{all.wicks}</span></div>
                <div><span>Times liquidated</span><span>0</span></div>
                <div><span>Average leverage</span><span>{(all.avgLev || 0).toFixed(1) + "x"}</span></div>
              </div>
              <button className="btn primary" disabled={!all.best} onClick={() => all.best && setShare(all.best)}>Share best trade</button>
            </div>
          </div>
          <div className="frame">
            <div className="fh"><h2>Wallet</h2></div>
            <div className="form" style={{ gap: 14 }}>
              <div className="rows">
                <div><span>Devnet {t.chain ? DOLLAR_LABEL[t.chain.dollar] : "USDC"}</span><span>{usd(t.balance)}</span></div>
                <div><span>Locked in positions and fades</span><span>{usd(locked)}</span></div>
              </div>
              <button
                className="btn"
                onClick={async () => {
                  const r = await t.faucet();
                  toast(r.ok ? r.value : r.error, r.ok ? <TxLink sig={r.sig} /> : undefined, r.ok ? "up" : "down");
                }}
              >
                {!t.chain ? "Get 500 paper USDC" : t.chain.dollar === "pangoUsd" ? "Get 1,000 pangoUSD + devnet SOL" : "Get devnet USDC from Circle ↗"}
              </button>
            </div>
          </div>
        </div>
      </div>

      {share && <ShareCard h={share} onClose={() => setShare(null)} />}
    </div>
  );
}
