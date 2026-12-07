"use client";

import { Liveline } from "liveline";
import { SOL_LIVE_WINDOW_SECONDS, useSolBbo } from "@/lib/useSolBbo";
import { usd } from "@/lib/format";

const formatMidpoint = (value: number) => usd(value, 4);

export function SolLiveChart() {
  const { points, state } = useSolBbo();
  const quote = points.at(-1);
  const status = { connecting: "Connecting", live: "Live", delayed: "Delayed - reconnecting" }[state];
  return (
    <section className="sol-live-chart" aria-label="SOL Hyperliquid midpoint chart">
      <div className="sol-live-header">
        <div>
          <span className="muted">Hyperliquid Mid</span>
          {quote && <b className="num">{formatMidpoint(quote.value)}</b>}
        </div>
        <span role="status" className={state === "live" ? "up" : "muted"}>
          {status}
        </span>
      </div>
      <div className="sol-live-plot">
        {quote ? (
          <Liveline
            data={points}
            value={quote.value}
            theme="dark"
            color="#ff6b13"
            window={SOL_LIVE_WINDOW_SECONDS}
            paused={state !== "live"}
            badge={false}
            pulse={false}
            momentum={false}
            formatValue={formatMidpoint}
          />
        ) : (
          <p className="sol-live-status muted">{state === "connecting" ? "Waiting for the first SOL quote..." : "No SOL quote yet. Reconnecting..."}</p>
        )}
      </div>
    </section>
  );
}
