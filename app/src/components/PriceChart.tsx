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
import { toCandles, type Tick } from "@/lib/ticks";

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

const CANDLE_REFRESH_MS = 15_000;

export function PriceChart({ asset, granularity, levels, marks = [], fit = false, ticks }: { asset: Asset; granularity: number; levels: ChartLevel[]; marks?: ChartMark[]; fit?: boolean; ticks?: Tick[] }) {
  const fromTicks = asset === "SIM" || granularity < 60;
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const lines = useRef<IPriceLine[]>([]);
  const markers = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const [loaded, setLoaded] = useState(0);
  const [candleStatus, setCandleStatus] = useState<"loading" | "ready" | "delayed" | "unavailable">("loading");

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
      priceLineVisible: true,
      priceLineColor: "#ff6b13",
      priceLineStyle: LineStyle.Dotted,
      lastValueVisible: true,
    });
    markers.current = createSeriesMarkers(series.current, []);
    chart.current = c;
    return () => {
      markers.current = null;
      lines.current = [];
      c.remove();
      chart.current = null;
      series.current = null;
    };
  }, []);

  useEffect(() => {
    chart.current?.timeScale().applyOptions({ secondsVisible: granularity < 60 });
    series.current?.applyOptions({ priceFormat: { type: "price", precision: asset === "BTC" ? 0 : 2, minMove: asset === "BTC" ? 1 : 0.01 } });
  }, [asset, granularity]);

  const shown = useRef(0);
  useEffect(() => {
    shown.current = 0;
    series.current?.setData([]);
  }, [asset, granularity, fromTicks]);

  useEffect(() => {
    const s = series.current;
    if (!s || !ticks?.length) return;
    if (fromTicks) {
      const candles = toCandles(ticks, granularity);
      s.setData(candles.map((c) => ({ ...c, time: c.time as UTCTimestamp })));
      if (!shown.current) {
        if (fit) chart.current?.timeScale().fitContent();
        else chart.current?.timeScale().scrollToRealTime();
        setLoaded((n) => n + 1);
      }
      shown.current = candles.length;
      setCandleStatus("ready");
      return;
    }
    const bars = s.data();
    const last = bars[bars.length - 1] as { time: number; open: number; high: number; low: number; close: number } | undefined;
    if (!last) return;
    for (const t of ticks) {
      const time = Math.floor(t.time / granularity) * granularity;
      if (time < last.time) continue;
      if (time === last.time) {
        last.high = Math.max(last.high, t.price);
        last.low = Math.min(last.low, t.price);
        last.close = t.price;
        s.update({ ...last, time: last.time as UTCTimestamp });
      } else {
        const bar = { time, open: last.close, high: Math.max(last.close, t.price), low: Math.min(last.close, t.price), close: t.price };
        s.update({ ...bar, time: bar.time as UTCTimestamp });
        Object.assign(last, bar);
      }
    }
  }, [ticks, fromTicks, granularity, fit]);

  useEffect(() => {
    if (fromTicks) {
      setCandleStatus("loading");
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hasData = false;
    series.current?.setData([]);
    setCandleStatus("loading");
    async function pull() {
      try {
        const candles = await loadCandles(asset as Exclude<Asset, "SIM">, granularity, 240, controller.signal);
        const s = series.current;
        if (controller.signal.aborted || !s) return;
        if (!candles.length) throw new Error("No candles");
        s.setData(candles.map((c) => ({ ...c, time: c.time as UTCTimestamp })));
        if (!hasData) {
          hasData = true;
          if (fit) chart.current?.timeScale().fitContent();
          else chart.current?.timeScale().scrollToRealTime();
          s.applyOptions({ priceFormat: { type: "price", precision: asset === "BTC" ? 0 : 2, minMove: asset === "BTC" ? 1 : 0.01 } });
        }
        setLoaded((n) => n + 1);
        setCandleStatus("ready");
      } catch {
        if (!controller.signal.aborted) setCandleStatus(hasData ? "delayed" : "unavailable");
      } finally {
        if (!controller.signal.aborted) timer = setTimeout(pull, CANDLE_REFRESH_MS);
      }
    }
    void pull();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [asset, granularity, fit, fromTicks]);

  // floor / cap / breakeven lines
  useEffect(() => {
    const s = series.current;
    if (!s) return;
    lines.current.forEach((l) => s.removePriceLine(l));
    lines.current = levels.map((lv) =>
      s.createPriceLine({ price: lv.price, color: lv.color, lineWidth: 1, lineStyle: lv.solid ? LineStyle.Solid : LineStyle.Dashed, axisLabelVisible: true, title: lv.title }),
    );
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

  return (
    <>
      <div ref={el} style={{ position: "absolute", inset: 0 }} />
      {candleStatus === "loading" || candleStatus === "unavailable" ? (
        <p className="candle-status" role="status">{candleStatus === "loading" ? (fromTicks ? "Waiting for live prices..." : "Loading candles...") : "Candle history unavailable. Retrying..."}</p>
      ) : candleStatus === "delayed" ? (
        <span className="candle-source muted" role="status">Candles delayed</span>
      ) : null}
    </>
  );
}
