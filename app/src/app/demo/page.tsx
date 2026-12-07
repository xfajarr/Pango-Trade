"use client";

// Scenario replay: one scripted trading day played in ~45 seconds, a Turbo position next to the same
// trade on a regular perp. No wallet needed; prices are simulated around today's SOL price.

import { useEffect, useMemo, useRef, useState } from "react";
import { DemoChart, type DemoBar, type DemoLine } from "@/components/DemoChart";
import { LeverageSlider } from "@/components/LeverageSlider";
import { FloorChip, RangeMeter } from "@/components/PositionsTable";
import { Slide } from "@/components/Slide";
import { TokenLogo } from "@/components/TokenLogo";
import { useMarket } from "@/state/market";
import { DAY_MS, markValue, payoutAt, quote } from "@/lib/pricing";
import { BARS, SCENARIOS, firstCross, pathAt, scenarioBars } from "@/lib/scenarios";
import { pct, px, signedUsd, usd } from "@/lib/format";
import type { Position } from "@/lib/types";

const STAKE = 100;
const DURATION_MS = 45000; // one simulated day at 1×

function hourLabel(p: number) {
  if (p >= 1) return "Expiry";
  const mins = Math.round(p * 24 * 60);
  return `${String(Math.floor(mins / 60)).padStart(2, "0")}:${String(mins % 60).padStart(2, "0")}`;
}

export default function DemoPage() {
  const { assets } = useMarket();
  const [scId, setScId] = useState(SCENARIOS[0].id);
  const [lev, setLev] = useState(5);
  const [p, setP] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [S0, setS0] = useState<number | null>(null);

  // entry = today's SOL price, frozen once so the replay is stable
  useEffect(() => {
    if (S0 === null && assets.SOL.ready) setS0(Math.round(assets.SOL.price * 100) / 100);
  }, [assets.SOL.ready, assets.SOL.price, S0]);
  const entry = S0 ?? 72;
  const vol = assets.SOL.vol;

  const sc = SCENARIOS.find((s) => s.id === scId)!;
  const toPx = (u: number) => entry * (1 + u / lev);

  // the replay clock
  const last = useRef<number | null>(null);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = (ts: number) => {
      const dt = last.current === null ? 0 : ts - last.current;
      last.current = ts;
      setP((x) => {
        const nx = Math.min(1, x + (dt * speed) / DURATION_MS);
        if (nx >= 1) setPlaying(false);
        return nx;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      last.current = null;
    };
  }, [playing, speed]);

  const reset = () => {
    setPlaying(false);
    setP(0);
  };

  // position math (same pricing as the live app)
  const q = useMemo(() => quote("long", entry, lev, 1, STAKE, vol), [entry, lev, vol]);
  const pos: Position = { id: "demo", asset: "SOL", side: "long", lev, days: 1, collateral: STAKE, entry, floor: q.floor, cap: q.cap, q: q.q, opened: 0, expiry: DAY_MS };
  const u = pathAt(sc, p);
  const S = toPx(u);
  const done = p >= 1;
  const turboVal = done ? payoutAt("long", q.q, q.floor, q.cap, S) : markValue("long", q.q, q.floor, q.cap, S, (1 - p) * DAY_MS, vol);
  const turboPnl = turboVal - STAKE;

  // the perp twin: same size, liquidated the moment price touches the floor level
  const liqT = useMemo(() => firstCross(sc, -1, "down"), [sc]);
  const backT = useMemo(() => (liqT === null ? null : firstCross(sc, -1, "up", liqT)), [sc, liqT]);
  const capT = useMemo(() => firstCross(sc, 3, "up"), [sc]);
  const liquidated = liqT !== null && p >= liqT;
  const perpPnl = liquidated ? -STAKE : STAKE * u; // $100 × L × (S/S0 − 1) = $100 × u

  // chart data
  const bars = useMemo<DemoBar[]>(() => {
    const d = new Date();
    const day0 = Math.floor(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()) / 1000);
    return scenarioBars(sc).map((b) => ({ time: day0 + b.i * 900, open: toPx(b.o), high: toPx(b.h), low: toPx(b.l), close: toPx(b.c) }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sc, entry, lev]);
  const shown = Math.max(1, Math.ceil(p * BARS));
  const lines = useMemo<DemoLine[]>(
    () => [
      { price: q.floor, color: "#f8607a", title: "Floor = perp liquidation" },
      { price: q.cap, color: "#34d399", title: "Cap" },
      { price: entry, color: "#8a8f98", title: "Entry" },
    ],
    [q.floor, q.cap, entry],
  );

  // event log
  const events: { t: number; text: string; tone: "mut" | "down" | "acc" | "up" }[] = [
    { t: 0, text: `Opened Long SOL ${lev}× with ${usd(STAKE, 0)} at ${px("SOL", entry)} on both.`, tone: "mut" },
  ];
  if (liqT !== null) events.push({ t: liqT, text: `Price touched ${px("SOL", q.floor)}. The perp is liquidated: −$100. Turbo is past its floor and still open.`, tone: "down" });
  if (backT !== null) events.push({ t: backT, text: `Price is back above ${px("SOL", q.floor)}. Turbo is still in the trade; the perp is gone.`, tone: "acc" });
  if (capT !== null) events.push({ t: capT, text: `Price passed the cap at ${px("SOL", q.cap)}. Turbo’s profit is now at its maximum.`, tone: "up" });
  const endS = toPx(pathAt(sc, 1));
  const endPay = payoutAt("long", q.q, q.floor, q.cap, endS);
  const endPerp = liqT !== null ? -STAKE : STAKE * pathAt(sc, 1);
  events.push({ t: 1, text: `Expiry at ${px("SOL", endS)}. Turbo pays ${usd(endPay)} (${signedUsd(endPay - STAKE)}). Perp: ${signedUsd(endPerp)}.`, tone: endPay >= STAKE ? "up" : "down" });
  const seen = events.filter((e) => p >= e.t);

  return (
    <div className="page">
      <div className="frame">
        <div className="fh">
          <div className="col" style={{ gap: 2 }}>
            <h2>Scenario replay</h2>
            <span className="muted" style={{ fontSize: 13 }}>One simulated trading day in about 45 seconds. The same Long on Turbo and on a regular perp. No wallet needed.</span>
          </div>
          <span className="chip mut">Simulated prices</span>
        </div>
        <div className="fb demo-scenarios">
          {SCENARIOS.map((s, i) => (
            <button key={s.id} className="frame demo-sc" aria-pressed={scId === s.id} onClick={() => { setScId(s.id); reset(); }}>
              <span className="num dim" style={{ fontSize: 13 }}>Scenario {i + 1}</span>
              <b style={{ fontSize: 17 }}>{s.title}</b>
              <span className="muted" style={{ fontSize: 14 }}>{s.blurb}</span>
            </button>
          ))}
        </div>
      </div>

      <div className="perps">
        <div className="col">
          <div className="frame">
            <div className="fh chart-head">
              <div className="mkt-name" style={{ fontWeight: 600, fontSize: 16 }}><TokenLogo asset="SOL" size={26} />SOL/USD</div>
              <div className="mkt-stats">
                <div className="bigpx">{px("SOL", S)}</div>
                <div className="stat"><span>Time</span><span>{hourLabel(p)}</span></div>
                <div className="stat"><span>From entry</span><span className={S >= entry ? "up" : "down"}>{pct(S / entry - 1, 2)}</span></div>
              </div>
              <div className="demo-controls">
                <button className="btn primary" onClick={() => (done ? (reset(), setTimeout(() => setPlaying(true), 0)) : setPlaying((x) => !x))}>
                  {playing ? "Pause" : done ? "Replay" : p > 0 ? "Resume" : "Play"}
                </button>
                <button className="btn" onClick={reset} disabled={p === 0}>Restart</button>
                <Slide className="seg">
                  {[1, 2, 4].map((v) => <button key={v} aria-pressed={speed === v} onClick={() => setSpeed(v)}>{v}×</button>)}
                </Slide>
              </div>
            </div>
            <div className="chart-box" style={{ height: 440 }}>
              <DemoChart bars={bars} shown={shown} lines={lines} decimals={2} />
            </div>
            <div className="demo-progress"><i style={{ width: `${p * 100}%` }} /></div>
          </div>

          <div className="frame">
            <div className="fh"><h2>What happened</h2><span className="muted" style={{ fontSize: 13 }}>{sc.expect}</span></div>
            <div className="demo-log">
              {seen.map((e, i) => (
                <div key={i} className="demo-ev">
                  <span className="num dim">{hourLabel(e.t)}</span>
                  <span className={`demo-dot ${e.tone}`} />
                  <span>{e.text}</span>
                </div>
              ))}
              {!playing && p === 0 && <div className="demo-ev"><span className="num dim">--:--</span><span className="demo-dot mut" /><span className="muted">Press Play to start the day.</span></div>}
            </div>
          </div>
        </div>

        <aside className="col order" style={{ gap: 8 }}>
          <div className="frame">
            <div className="fh"><h2>Your trade</h2><span className="chip up">Long SOL</span></div>
            <div className="form" style={{ gap: 14 }}>
              <div className="field">
                <div className="field-top"><span>Leverage</span><span>You pay {usd(STAKE, 0)} · settles in 1 day</span></div>
                <LeverageSlider id="demo-lev" value={lev} onChange={(v) => { setLev(v); reset(); }} />
              </div>
              <div className="summary">
                <div><span>Floor</span><b className="num">{px("SOL", q.floor)}</b><em className="num down">{pct(q.floor / entry - 1, 1)}</em></div>
                <div><span>Cap</span><b className="num">{px("SOL", q.cap)}</b><em className="num up">{pct(q.cap / entry - 1, 1)}</em></div>
                <div><span>Max profit</span><b className="num up">{signedUsd(q.maxProfit, 0)}</b><em className="num dim">{(q.maxProfit / STAKE).toFixed(1)}×</em></div>
              </div>
            </div>
          </div>

          <div className="frame demo-card">
            <div className="row-between"><b>Regular perp {lev}×</b>{liquidated ? <span className="chip down">Liquidated</span> : <span className="chip mut">Open</span>}</div>
            <div className={`demo-pnl ${perpPnl >= 0 ? "up" : "down"}`}>{signedUsd(perpPnl)}</div>
            <span className="muted" style={{ fontSize: 13 }}>{liquidated ? `Closed by force at ${px("SOL", q.floor)}. It can’t come back.` : `Liquidation at ${px("SOL", q.floor)}, checked every second.`}</span>
          </div>

          <div className="frame demo-card" style={{ borderColor: "var(--accent-line)" }}>
            <div className="row-between"><b>Turbo {lev}×</b>{done ? <span className={`chip ${turboPnl >= 0 ? "up" : "down"}`}>Settled</span> : <FloorChip p={pos} S={S} />}</div>
            <div className={`demo-pnl ${turboPnl >= 0 ? "up" : "down"}`}>{signedUsd(turboPnl)}</div>
            <div className="meter-cell"><RangeMeter p={pos} S={S} up={turboPnl >= 0} /><span className="num muted" style={{ fontSize: 13 }}>{done ? `paid ${usd(turboVal)}` : `worth ${usd(turboVal)} now`}</span></div>
            <span className="muted" style={{ fontSize: 13 }}>{done ? "Paid on the price at expiry." : "The floor only counts at expiry."}</span>
          </div>

          {done && (
            <div className="frame demo-card">
              <b>Result</b>
              <span style={{ fontSize: 15 }}>Turbo <span className={`num ${turboPnl >= 0 ? "up" : "down"}`}>{signedUsd(turboPnl)}</span> vs perp <span className={`num ${perpPnl >= 0 ? "up" : "down"}`}>{signedUsd(perpPnl)}</span></span>
              <span className="muted" style={{ fontSize: 13 }}>{sc.expect}</span>
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
