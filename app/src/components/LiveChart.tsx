"use client";

import { useMemo } from "react";
import { Liveline } from "liveline";
import type { Asset } from "@/lib/pricing";
import { px } from "@/lib/format";
import { toCandles, type Tick } from "@/lib/ticks";
import type { ChartMode } from "./PriceChart";

export function LiveChart({
  asset,
  ticks,
  granularity,
  mode,
  windowSecs,
  reference,
}: {
  asset: Asset;
  ticks: Tick[];
  granularity: number;
  mode: ChartMode;
  windowSecs: number;
  reference?: { value: number; label: string };
}) {
  const { data, candles, live, value } = useMemo(() => {
    const all = toCandles(ticks, granularity);
    return {
      data: ticks.map((t) => ({ time: t.time, value: t.price })),
      candles: all.slice(0, -1),
      live: all[all.length - 1],
      value: ticks.length ? ticks[ticks.length - 1].price : 0,
    };
  }, [ticks, granularity]);

  return (
    <div style={{ position: "absolute", inset: 0 }}>
      <Liveline
        key={mode}
        theme="dark"
        color="#ff6b13"
        mode={mode}
        data={data}
        value={value}
        candles={candles}
        liveCandle={live}
        candleWidth={granularity}
        window={windowSecs}
        lerpSpeed={0.8}
        pulse={false}
        momentum={false}
        degen={false}
        fill={false}
        badgeTail={false}
        loading={!ticks.length}
        emptyText="Waiting for live prices..."
        referenceLine={reference}
        formatValue={(v) => px(asset, v)}
      />
    </div>
  );
}
