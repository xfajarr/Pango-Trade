"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesMarkersPluginApi,
  type Time,
  type IPriceLine,
  type ISeriesApi,
  type UTCTimestamp,
} from "lightweight-charts";
import { loadCandles } from "@/state/market";
import type { Asset } from "@/lib/pricing";

export interface ChartLevel {
  price: number;
  color: string;
  title: string;
  solid?: boolean;
  fit?: boolean; // stretch the price scale so this line stays in view
}

/** A point in time to flag on the chart, e.g. when a position opened. */
export interface ChartMark {
  time: number; // ms
  text: string;
  color: string;
}

interface Bar {
  time: UTCTimestamp;
  open: number;
  high: number;
  low: number;
  close: number;
}

export function PriceChart({ asset, granularity, price, levels, marks = [], fit = false }: { asset: Asset; granularity: number; price: number; levels: ChartLevel[]; marks?: ChartMark[]; fit?: boolean }) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const last = useRef<Bar | null>(null);
  const lines = useRef<IPriceLine[]>([]);
  const nowLine = useRef<IPriceLine | null>(null);
  const lastPx = useRef(0);
  const markers = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const [loaded, setLoaded] = useState(0);

  // create chart once
  useEffect(() => {
    if (!el.current) return;
    // canvas can't resolve CSS vars, so read the loaded Mona Sans family name
    const numFont = getComputedStyle(document.documentElement).getPropertyValue("--font-mona").trim() || "sans-serif";
    const c = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#8a8f98", fontFamily: numFont, fontSize: 12, attributionLogo: false },
      grid: { vertLines: { color: "rgba(255, 255, 255, 0.035)" }, horzLines: { color: "rgba(255, 255, 255, 0.035)" } },
      rightPriceScale: { borderColor: "#1b1c20", scaleMargins: { top: 0.12, bottom: 0.08 } },
      timeScale: { borderColor: "#1b1c20", timeVisible: true, secondsVisible: false, rightOffset: 4 },
      crosshair: { mode: CrosshairMode.Normal, vertLine: { color: "#5e626b", labelBackgroundColor: "#2e3138" }, horzLine: { color: "#5e626b", labelBackgroundColor: "#2e3138" } },
    });
    series.current = c.addSeries(CandlestickSeries, {
      upColor: "#34d399", downColor: "#f8607a", wickUpColor: "#34d399", wickDownColor: "#f8607a", borderVisible: false,
      // the live price line is drawn by hand (below) so it always sits above the level lines
      priceLineVisible: false,
      lastValueVisible: false,
    });
    markers.current = createSeriesMarkers(series.current, []);
    chart.current = c;
    return () => {
      markers.current = null;
      nowLine.current = null;
      lines.current = [];
      c.remove();
      chart.current = null;
      series.current = null;
    };
  }, []);

  // load history on asset / timeframe change
  useEffect(() => {
    let alive = true;
    last.current = null;
    series.current?.setData([]);
    loadCandles(asset, granularity, 240)
      .then((cs) => {
        if (!alive || !series.current) return;
        const bars = cs.map((c) => ({ ...c, time: c.time as UTCTimestamp }));
        series.current.setData(bars);
        last.current = bars[bars.length - 1] ?? null;
        // fit: stretch the loaded history across the whole width instead of leaving it at the default bar spacing
        if (fit) chart.current?.timeScale().fitContent();
        else chart.current?.timeScale().scrollToRealTime();
        setLoaded((n) => n + 1);
        series.current.applyOptions({ priceFormat: { type: "price", precision: asset === "BTC" ? 0 : 2, minMove: asset === "BTC" ? 1 : 0.01 } });
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset, granularity]);

  // live tick into the last bar
  useEffect(() => {
    const s = series.current;
    const l = last.current;
    if (!s || !l || !price) return;
    const bucket = (Math.floor(Date.now() / 1000 / granularity) * granularity) as UTCTimestamp;
    const bar: Bar = bucket > l.time ? { time: bucket, open: l.close, high: Math.max(l.close, price), low: Math.min(l.close, price), close: price } : { ...l, high: Math.max(l.high, price), low: Math.min(l.low, price), close: price };
    s.update(bar);
    last.current = bar;
    lastPx.current = price;
    if (nowLine.current) nowLine.current.applyOptions({ price });
    else nowLine.current = s.createPriceLine({ price, color: "#ff6b13", lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "" });
  }, [price, granularity]);

  // floor / cap / breakeven lines
  useEffect(() => {
    const s = series.current;
    if (!s) return;
    lines.current.forEach((l) => s.removePriceLine(l));
    if (nowLine.current) s.removePriceLine(nowLine.current);
    lines.current = levels.map((lv) =>
      s.createPriceLine({ price: lv.price, color: lv.color, lineWidth: 1, lineStyle: lv.solid ? LineStyle.Solid : LineStyle.Dashed, axisLabelVisible: true, title: lv.title }),
    );
    // live price last, so its orange line and label are never hidden under a level at the same price
    const px0 = lastPx.current || price;
    nowLine.current = px0 ? s.createPriceLine({ price: px0, color: "#ff6b13", lineWidth: 1, lineStyle: LineStyle.Dotted, axisLabelVisible: true, title: "" }) : null;
    const fit = levels.filter((lv) => lv.fit).map((lv) => lv.price);
    s.applyOptions({
      autoscaleInfoProvider: fit.length
        ? (orig: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
            const r = orig();
            if (!r) return r;
            return { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, ...fit), maxValue: Math.max(r.priceRange.maxValue, ...fit) } };
          }
        : undefined,
    });
    // price only seeds the live line here; ticks move it in the effect above
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [levels]);

  // time flags, snapped to the bar they fall in (only once history is in)
  useEffect(() => {
    const first = loaded ? (series.current?.data()[0]?.time as number | undefined) : undefined;
    markers.current?.setMarkers(
      marks
        .map((m) => ({ ...m, t: Math.floor(m.time / 1000 / granularity) * granularity }))
        .filter((m) => first !== undefined && m.t >= first && m.t <= Date.now() / 1000)
        .map((m) => ({ time: m.t as UTCTimestamp, position: "belowBar" as const, shape: "arrowUp" as const, color: m.color, text: m.text })),
    );
  }, [marks, granularity, loaded]);

  return <div ref={el} style={{ position: "absolute", inset: 0 }} />;
}
