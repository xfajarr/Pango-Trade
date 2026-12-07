"use client";

import { useEffect, useRef } from "react";
import { CandlestickSeries, ColorType, LineStyle, createChart, type IChartApi, type IPriceLine, type ISeriesApi, type UTCTimestamp } from "lightweight-charts";

export interface DemoBar {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
}

export interface DemoLine {
  price: number;
  color: string;
  title: string;
}

/** Candles for a scripted day, revealed up to `shown` bars, with level lines. */
export function DemoChart({ bars, shown, lines, decimals }: { bars: DemoBar[]; shown: number; lines: DemoLine[]; decimals: number }) {
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const priceLines = useRef<IPriceLine[]>([]);

  useEffect(() => {
    if (!el.current) return;
    const numFont = getComputedStyle(document.documentElement).getPropertyValue("--font-mona").trim() || "sans-serif";
    const c = createChart(el.current, {
      autoSize: true,
      layout: { background: { type: ColorType.Solid, color: "transparent" }, textColor: "#8a8f98", fontFamily: numFont, fontSize: 12, attributionLogo: false },
      grid: { vertLines: { color: "rgba(255, 255, 255, 0.035)" }, horzLines: { color: "rgba(255, 255, 255, 0.035)" } },
      rightPriceScale: { borderColor: "#1b1c20", scaleMargins: { top: 0.1, bottom: 0.1 } },
      timeScale: { borderColor: "#1b1c20", timeVisible: true, secondsVisible: false, fixLeftEdge: true, fixRightEdge: true, lockVisibleTimeRangeOnResize: true },
      handleScroll: false,
      handleScale: false,
    });
    series.current = c.addSeries(CandlestickSeries, { upColor: "#34d399", downColor: "#f8607a", wickUpColor: "#34d399", wickDownColor: "#f8607a", borderVisible: false, priceLineColor: "#ff6b13" });
    chart.current = c;
    return () => {
      c.remove();
      chart.current = null;
      series.current = null;
    };
  }, []);

  useEffect(() => {
    const s = series.current;
    if (!s) return;
    s.applyOptions({ priceFormat: { type: "price", precision: decimals, minMove: 1 / 10 ** decimals } });
    // a transparent full-day series keeps the time axis and price range fixed while candles appear
    const data = bars.map((b, i) =>
      i < shown
        ? { time: b.time as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close }
        : { time: b.time as UTCTimestamp, open: b.open, high: b.high, low: b.low, close: b.close, color: "rgba(0,0,0,0)", wickColor: "rgba(0,0,0,0)" },
    );
    s.setData(data);
    chart.current?.timeScale().fitContent();
  }, [bars, shown, decimals]);

  useEffect(() => {
    const s = series.current;
    if (!s) return;
    priceLines.current.forEach((l) => s.removePriceLine(l));
    priceLines.current = lines.map((l) => s.createPriceLine({ price: l.price, color: l.color, lineWidth: 1, lineStyle: LineStyle.Dashed, axisLabelVisible: true, title: l.title }));
  }, [lines]);

  return <div ref={el} style={{ position: "absolute", inset: 0 }} />;
}
