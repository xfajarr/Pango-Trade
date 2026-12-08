"use client";
import { durLabel } from "@/lib/durations";

import { useEffect, useState } from "react";
import { useMarket } from "@/state/market";
import { usePango } from "@/state/pango";
import { countdown, pct, px, signedUsd, usd, assetLabel } from "@/lib/format";
import type { Position } from "@/lib/types";
import { useToast } from "./Toasts";
import { TokenLogo } from "./TokenLogo";
import { DotGlow } from "./DotGlow";
import { Skel } from "./Skel";
import { TxLink } from "./TxLink";

const SEGMENTS = 16;

/** Where the mark sits between floor (0) and cap (1). */
export function rangeFrac(p: Position, S: number) {
  const f = p.side === "long" ? (S - p.floor) / (p.cap - p.floor) : (p.floor - S) / (p.floor - p.cap);
  return Math.min(1, Math.max(0, f));
}

/** Segmented floor→cap meter; the entry segment is marked white. */
export function RangeMeter({ p, S, up }: { p: Position; S: number; up: boolean }) {
  const f = rangeFrac(p, S);
  const entry = Math.round(rangeFrac(p, p.entry) * (SEGMENTS - 1));
  const lit = Math.round(f * SEGMENTS);
  return (
    <span className={`meter ${up ? "up" : "down"}`} aria-hidden="true">
      {Array.from({ length: SEGMENTS }, (_, i) => (
        <i key={i} className={`${i < lit ? "on" : ""}${i === entry ? " mark" : ""}`} />
      ))}
    </span>
  );
}

/** Distance from the floor, as a coloured chip. */
export function FloorChip({ p, S }: { p: Position; S: number }) {
  const past = p.side === "long" ? S < p.floor : S > p.floor;
  if (past) return <span className="chip past">Past floor, still open</span>;
  const dist = p.side === "long" ? S / p.floor - 1 : p.floor / S - 1;
  const cls = dist > 0.1 ? "safe" : dist > 0.03 ? "warn" : "risk";
  return <span className={`chip ${cls} num`}>{pct(dist, 1)} above floor</span>;
}

export function PositionsTable({ withClose = true }: { withClose?: boolean }) {
  const { positions, positionValue, closePosition, chain } = usePango();
  const [busy, setBusy] = useState<string | null>(null);
  const { assets, now } = useMarket();
  const toast = useToast();
  const [confirm, setConfirm] = useState<string | null>(null);

  useEffect(() => {
    if (!confirm) return;
    const t = setTimeout(() => setConfirm(null), 4000);
    return () => clearTimeout(t);
  }, [confirm]);

  if (!positions.length)
    return (
      <div className="empty dot-host">
        <DotGlow origin={[0.5, 0.5]} reach={0.45} />
        <b>No open positions</b>
        <span>Pick a side, leverage and duration to open one.</span>
      </div>
    );

  return (
    <div className="tbl-wrap">
      <table className="pos-table pos-v2">
        <thead>
          <tr>
            <th>Position</th>
            <th>Floor → cap</th>
            <th className="r">Entry</th>
            <th className="r">Mark</th>
            <th className="r">PnL if closed now</th>
            <th className="r">Value</th>
            <th>Above floor</th>
            <th className="r">Settles in</th>
            {withClose && <th className="r" aria-label="Actions" />}
          </tr>
        </thead>
        <tbody>
          {positions.map((p) => {
            const m = assets[p.asset];
            const expired = now >= p.expiry;
            const cutoff = !expired && chain && p.expiry - now <= 60e3; // the program refuses early close in the last minute
            const S = m.ready ? m.price : p.entry;
            const v = positionValue(p);
            const pnl = v - p.collateral;
            const tone = pnl > 0 ? "up" : pnl < 0 ? "down" : "";
            const past = p.side === "long" ? S < p.floor : S > p.floor;
            const dist = p.side === "long" ? S / p.floor - 1 : p.floor / S - 1;
            const risk = past ? "risk" : dist > 0.1 ? "safe" : dist > 0.03 ? "warn" : "risk";
            return (
              <tr key={p.id}>
                <td data-label="Position" className="pc-pos">
                  <div className="mkt-name">
                    <TokenLogo asset={p.asset} size={28} />
                    <div className="cell2">
                      <span className="cell2-top"><b>{assetLabel(p.asset)}</b><span className={`chip ${p.side === "long" ? "up" : "down"}`}>{p.side === "long" ? "Long" : "Short"} {p.lev}x</span></span>
                      <span className="sub num">{usd(p.collateral, 0)} in · {durLabel(p.days)}</span>
                    </div>
                  </div>
                </td>
                <td data-label="Floor → cap" className="pc-wide">
                  <div className="meter-cell">
                    <RangeMeter p={p} S={S} up={pnl >= 0} />
                    <span className={`num ${tone}`} style={{ fontSize: 13 }}>{Math.round(rangeFrac(p, S) * 100)}%</span>
                  </div>
                </td>
                <td data-label="Entry" className="r num">{px(p.asset, p.entry)}</td>
                <td data-label="Mark" className="r num">{m.ready ? px(p.asset, m.price) : <Skel />}</td>
                <td data-label="PnL if closed now" className="r">
                  <div className="cell2">
                    <span className={`pnl-big ${tone}`}>{signedUsd(pnl)}</span>
                    <span className={`sub num ${tone}`}>{pct(pnl / p.collateral, 1)}</span>
                  </div>
                </td>
                <td data-label="Value" className="r num">{usd(v)}</td>
                <td data-label="Above floor">
                  <span className={`chip ${risk} num`} title={past ? "Price is past the floor; only the price at expiry counts" : "Distance from the floor"}>
                    {past ? "Past floor" : pct(dist, 1)}
                  </span>
                </td>
                <td data-label="Settles in" className="r num" title={expired ? "The keeper settles at the Pyth price at expiry and pays your wallet automatically" : undefined}>
                  {expired ? "Settling…" : countdown(p.expiry - now)}
                </td>
                {withClose && (
                  <td className="r pc-act">
                    <button
                      className={`btn close-btn ${confirm === p.id ? "confirm" : ""}`}
                      disabled={expired || !!cutoff || busy !== null || (!chain && !m.ready)}
                      title={expired ? "Settling: the keeper pays your wallet automatically at the expiry price" : cutoff ? "Too close to expiry: it settles at the expiry price" : `Close now for about ${usd(v)}`}
                      onClick={async () => {
                        if (confirm !== p.id) return setConfirm(p.id);
                        setConfirm(null);
                        setBusy(p.id);
                        const r = await closePosition(p.id).finally(() => setBusy(null));
                        if (!r.ok) return toast(r.error, undefined, "down");
                        const got = r.value;
                        {
                          const side = p.side === "long" ? "Long" : "Short";
                          toast(`Closed ${assetLabel(p.asset)} ${side} ${p.lev}x`, <TxLink sig={r.sig} />, got >= p.collateral ? "up" : "down", {
                            label: "Position closed",
                            value: signedUsd(got - p.collateral),
                            pct: pct((got - p.collateral) / p.collateral, 1),
                            left: `${assetLabel(p.asset)} ${side} ${p.lev}x · ${usd(p.collateral, 0)} in`,
                            right: `Got ${usd(got)}`,
                          });
                        }
                      }}
                    >
                      {expired ? "Settling…" : busy === p.id ? "Confirm…" : cutoff ? "Settles soon" : confirm === p.id ? `Get ~${usd(v)}` : "Close"}
                    </button>
                  </td>
                )}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
