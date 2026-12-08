"use client";

import { useEffect, useState } from "react";
import { TokenLogo } from "@/components/TokenLogo";
import { usePango } from "@/state/pango";
import { leaderRows } from "@/lib/chain";
import { useMarket } from "@/state/market";
import { pct, shortAddr, signedUsd, usd } from "@/lib/format";
import { userStats } from "@/lib/stats";
import type { Activity, LeaderRow, TradeEvent } from "@/lib/types";
import { Slide } from "@/components/Slide";
import { Skel } from "@/components/Skel";

const PERIODS = { w: { label: "This week", ms: 7 * 864e5 }, m: { label: "30 days", ms: 30 * 864e5 }, a: { label: "All time", ms: Infinity } } as const;
type PeriodKey = keyof typeof PERIODS;

function verb(e: TradeEvent) {
  const what = e.lev ? `${e.side === "long" ? "Long" : "Short"} ${e.asset} ${e.lev}x` : `${e.side === "up" ? "Up" : "Down"} · ${e.label ?? e.asset}`;
  const act = { open: "opened", close: "closed", settle: "settled", bet: "bet", resolve: "resolved", fill: "faded" }[e.type];
  return { act, what };
}

export default function LeaderboardPage() {
  const { history, owner, demo, chain } = usePango();
  const all = chain?.all;
  const { now } = useMarket();
  const [period, setPeriod] = useState<PeriodKey>("w");
  const [metric, setMetric] = useState<"pnl" | "roi">("pnl");
  const [rows, setRows] = useState<LeaderRow[] | null>(null);
  const [act, setAct] = useState<Activity | null>(null);

  // On-chain: rank settled positions and derive activity straight from the program accounts.
  useEffect(() => {
    if (!all) return;
    const since = Number.isFinite(PERIODS[period].ms) ? Date.now() - PERIODS[period].ms : 0;
    setRows(leaderRows(all, since));
    const bucket = (lev: number) => (lev <= 5 ? 0 : lev <= 10 ? 1 : lev <= 20 ? 2 : lev <= 30 ? 3 : 4);
    const oi: Activity["oi"] = { SOL: [0, 0, 0, 0, 0], BTC: [0, 0, 0, 0, 0], ETH: [0, 0, 0, 0, 0] };
    const open = all.filter((p) => !p.settled);
    for (const p of open) oi[p.asset][bucket(p.lev)] += p.collateral;
    const dayAgo = Date.now() - 864e5;
    const recent = all.filter((p) => p.opened >= dayAgo);
    const feed: TradeEvent[] = all
      .flatMap((p) => {
        const base = { id: p.address, wallet: p.owner, asset: p.asset, side: p.side, lev: p.lev, days: p.days, collateral: p.collateral };
        const opened: TradeEvent = { ...base, key: `open:${p.address}`, type: "open", t: p.opened };
        if (!p.settled) return [opened];
        const done: TradeEvent = { ...base, key: `settle:${p.address}`, type: p.closedEarly ? "close" : "settle", t: p.closedEarly ? p.opened : p.expiry, pnl: p.payout - p.collateral };
        return [opened, done];
      })
      .sort((a, b) => b.t - a.t)
      .slice(0, 30);
    setAct({
      feed,
      oi,
      openInterest: open.reduce((a, p) => a + p.collateral, 0),
      volume24h: recent.reduce((a, p) => a + p.collateral, 0),
      traders24h: new Set(recent.map((p) => p.owner)).size,
    });
  }, [all, period]);

  useEffect(() => {
    if (all) return;
    let alive = true;
    const pull = () => fetch(`/api/leaderboard?period=${period}`).then((r) => r.json()).then((b: { rows: LeaderRow[] }) => alive && setRows(b.rows)).catch(() => {});
    pull();
    const id = setInterval(pull, 15e3);
    return () => { alive = false; clearInterval(id); };
  }, [period, all]);

  useEffect(() => {
    if (all) return;
    let alive = true;
    const pull = () => fetch("/api/activity").then((r) => r.json()).then((b: Activity) => alive && setAct(b)).catch(() => {});
    pull();
    const id = setInterval(pull, 5e3);
    return () => { alive = false; clearInterval(id); };
  }, [all]);

  const sorted = [...(rows ?? [])].sort((a, b) => (metric === "pnl" ? b.pnl - a.pnl : b.roi - a.roi));
  const mine = owner ? sorted.findIndex((r) => r.wallet === owner) : -1;
  const local = userStats(history, Number.isFinite(PERIODS[period].ms) ? Date.now() - PERIODS[period].ms : 0);
  const me = mine >= 0 ? sorted[mine] : null;
  const podium = [1, 0, 2];
  const oiMax = Math.max(1, ...(act ? [...act.oi.SOL, ...act.oi.BTC, ...(act.oi.ETH ?? [])] : [1]));

  return (
    <div className="page">
      <div className="lb-top">
        <div className="frame">
          <div className="fh">
            <h2>Top traders</h2>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <Slide className="seg">{(Object.keys(PERIODS) as PeriodKey[]).map((k) => <button key={k} aria-pressed={period === k} onClick={() => setPeriod(k)}>{PERIODS[k].label}</button>)}</Slide>
              <Slide className="seg"><button aria-pressed={metric === "pnl"} onClick={() => setMetric("pnl")}>PnL</button><button aria-pressed={metric === "roi"} onClick={() => setMetric("roi")}>ROI</button></Slide>
            </div>
          </div>
          <div className="podium">
            {podium.map((i) => {
              const x = sorted[i];
              return (
                <div key={i} className={`pod p${i + 1} ${x ? "" : "empty-slot"}`}>
                  <span className="name num">{x ? shortAddr(x.wallet) : "Open spot"}</span>
                  <span className={`pnl ${!x ? "dim" : (metric === "pnl" ? x.pnl : x.roi) < 0 ? "down" : "up"}`}>{x ? (metric === "pnl" ? signedUsd(x.pnl, 0) : pct(x.roi, 0)) : (metric === "pnl" ? usd(0, 0) : "0%")}</span>
                  <div className="block">{i + 1}</div>
                </div>
              );
            })}
          </div>
        </div>

        <div className="frame">
          <div className="fh"><h2>Your standing</h2>{owner && <span className="num muted">{shortAddr(owner)}</span>}</div>
          <div className="form">
            <div className="standing">
              <span className="metric-k">Rank</span>
              <div className="standing-v">
                <b className={`num ${me ? "" : "unranked"}`}>{me ? `#${mine + 1}` : "Unranked"}</b>
                {me && <span className="metric-badge num">of {sorted.length} traders</span>}
              </div>
              {!me && (
                <p className="standing-note">
                  {!owner ? "Connect a wallet to get ranked." : demo ? "Demo trades stay off the leaderboard." : "Close or settle a trade to get ranked."}
                </p>
              )}
            </div>
            <div className="rows">
              <div><span>PnL</span><span className={(me?.pnl ?? local.pnl) > 0 ? "up" : (me?.pnl ?? local.pnl) < 0 ? "down" : ""}>{signedUsd(me?.pnl ?? local.pnl)}</span></div>
              <div><span>ROI</span><span>{pct(me?.roi ?? local.roi, 1)}</span></div>
              <div><span>Win rate</span><span>{Math.round(((me?.trades ?? local.trades) ? (me?.winRate ?? local.winRate) : 0) * 100) + "%"}</span></div>
              <div><span>Trades</span><span>{me?.trades ?? local.trades}</span></div>
              <div><span>Wicks survived</span><span>{me?.wicks ?? local.wicks}</span></div>
              <div><span>Times liquidated</span><span>0</span></div>
            </div>
          </div>
        </div>
      </div>

      <div className="lb">
        <div className="frame">
          <div className="fh"><h2>Rankings</h2><span className="muted" style={{ fontSize: 14 }}>Ranked on closed and settled trades</span></div>
          {rows === null ? (
            <div className="empty">Loading rankings…</div>
          ) : sorted.length === 0 ? (
            <div className="empty"><b>No ranked traders yet</b><span>Close or settle a position and you take the first spot.</span></div>
          ) : (
            <div className="tbl-wrap">
              <table>
                <thead><tr><th>#</th><th>Trader</th><th className="r">PnL</th><th className="r">ROI</th><th className="r">Win rate</th><th className="r">Trades</th><th className="r">Avg lev</th><th className="r">Wicks survived</th></tr></thead>
                <tbody>
                  {sorted.slice(0, 50).map((x, i) => (
                    <tr key={x.wallet} className={x.wallet === owner ? "me" : undefined}>
                      <td className="rank">{i + 1}</td>
                      <td><div className="mkt-name"><span className="num">{shortAddr(x.wallet)}</span>{x.wallet === owner && <span className="chip acc">You</span>}</div></td>
                      <td className={`r num ${x.pnl >= 0 ? "up" : "down"}`}>{signedUsd(x.pnl)}</td>
                      <td className={`r num ${x.roi >= 0 ? "up" : "down"}`}>{pct(x.roi, 1)}</td>
                      <td className="r num">{Math.round(x.winRate * 100)}%</td>
                      <td className="r num">{x.trades}</td>
                      <td className="r num">{(x.avgLev || 0).toFixed(1) + "x"}</td>
                      <td className="r num">{x.wicks}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="col">
          <div className="frame">
            <div className="fh"><h2>Live trades</h2><span className="pill"><span className="dot" />live</span></div>
            {!act ? <div className="empty">Loading…</div> : act.feed.length === 0 ? (
              <div className="empty"><b>No trades yet</b><span>Trades from every wallet show up here as they happen.</span></div>
            ) : (
              <div>
                {act.feed.slice(0, 12).map((e) => {
                  const ago = Math.max(1, Math.round((now - e.t) / 1000));
                  const { act: a, what } = verb(e);
                  const money = e.pnl !== undefined ? signedUsd(e.pnl, 2) : usd(e.collateral, 0);
                  return (
                    <div key={e.key} className="feed-row">
                      <span className="av"><TokenLogo asset={e.asset} size={22} /></span>
                      <span className="who"><span className="num">{shortAddr(e.wallet)}</span> <span className="muted">{a}</span> <span className={e.side === "long" || e.side === "up" ? "up" : "down"}>{what}</span></span>
                      <span className={`num r ${e.pnl === undefined ? "" : e.pnl >= 0 ? "up" : "down"}`}>{money}<br /><span className="dim" style={{ fontSize: 12 }}>{ago < 60 ? `${ago}s` : ago < 3600 ? `${Math.round(ago / 60)}m` : `${Math.round(ago / 3600)}h`} ago</span></span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
          <div className="frame">
            <div className="fh"><h2>Open interest by leverage</h2><span className="num muted">{act ? usd(act.openInterest, 0) : <Skel w={64} />}</span></div>
            <div className="heat">
              <span />
              {["2-5x", "6-10x", "11-20x", "21-30x", "31-50x"].map((l) => <span key={l} className="h">{l}</span>)}
              {(["SOL", "BTC", "ETH"] as const).map((a) => [
                <span key={a} className="rl"><TokenLogo asset={a} size={18} />{a}</span>,
                ...(act?.oi[a] ?? [0, 0, 0, 0, 0]).map((v, j) => (
                  <span key={a + j} className="c" style={{ background: v ? `rgba(255,107,19,${(0.08 + (v / oiMax) * 0.55).toFixed(2)})` : "var(--s2)" }}>{usd(v, 0)}</span>
                )),
              ])}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
