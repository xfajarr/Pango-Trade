"use client";

import { useEffect, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  LineSeries,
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
import type { Candle } from "@/lib/types";
import { toCandles, type Tick } from "@/lib/ticks";

export interface ChartLevel {
  price: number;
  color: string;
  title: string;
  solid?: boolean;
  fit?: boolean;
}

export interface ChartSegment {
  price: number;
  color: string;
  title: string;
  from: number;
  to: number;
}

export interface ChartMark {
  time: number;
  text: string;
  color: string;
}

export type ChartMode = "candle" | "line";

const CANDLE_REFRESH_MS = 15_000;
const SOURCE_LABEL = { sim: "Sim oracle", pyth: "Pyth", hyperliquid: "Hyperliquid" } as const;

const snap = (ms: number, g: number) => (Math.floor(ms / 1000 / g) * g) as UTCTimestamp;

const MAX_FUTURE_BARS = 600;

const NONE: never[] = [];

function setBars(candleSeries: ISeriesApi<"Candlestick"> | null, lineSeries: ISeriesApi<"Line"> | null, candles: Candle[], g: number, until?: number) {
  const future: { time: UTCTimestamp }[] = [];
  const last = candles[candles.length - 1];
  if (last && until !== undefined) {
    const end = snap(until, g);
    for (let t = last.time + g; t <= end && future.length < MAX_FUTURE_BARS; t += g) future.push({ time: t as UTCTimestamp });
  }
  candleSeries?.setData([...candles.map((c) => ({ ...c, time: c.time as UTCTimestamp })), ...future]);
  lineSeries?.setData([...candles.map((c) => ({ time: c.time as UTCTimestamp, value: c.close })), ...future]);
  return { bars: candles.length, future: future.length };
}

function frame(c: IChartApi | null, framed: { current: string }, key: string, fit: boolean, span: { bars: number; future: number }, focused: boolean) {
  if (!c || !span.bars || framed.current === key) return;
  framed.current = key;
  const ts = c.timeScale();
  if (focused) {
    const to = span.bars + span.future + 1;
    const visible = Math.min(400, Math.max(40, span.future * 2));
    ts.setVisibleLogicalRange({ from: to - visible, to });
  } else if (fit) ts.fitContent();
  else ts.scrollToRealTime();
}

interface Edge {
  title: string;
  price: number;
  color: string;
  up: boolean;
}

export function PriceChart({
  asset,
  granularity,
  levels = NONE,
  segments = NONE,
  viewFrom,
  viewTo,
  marks = NONE,
  fit = false,
  ticks,
  mode = "candle",
}: {
  asset: Asset;
  granularity: number;
  levels?: ChartLevel[];
  segments?: ChartSegment[];
  viewFrom?: number;
  viewTo?: number;
  marks?: ChartMark[];
  fit?: boolean;
  ticks?: Tick[];
  mode?: ChartMode;
}) {
  const fromTicks = asset === "SIM" || granularity < 60;
  const source = asset === "SIM" ? "sim" : fromTicks ? "pyth" : "hyperliquid";
  const el = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const series = useRef<ISeriesApi<"Candlestick"> | null>(null);
  const line = useRef<ISeriesApi<"Line"> | null>(null);
  const segSeries = useRef<ISeriesApi<"Line">[]>([]);
  const segMarkers = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const lines = useRef<IPriceLine[]>([]);
  const markers = useRef<ISeriesMarkersPluginApi<Time> | null>(null);
  const framed = useRef("");
  const [loaded, setLoaded] = useState(0);
  const [edges, setEdges] = useState<Edge[]>([]);
  const focused = viewFrom !== undefined && viewTo !== undefined;
  const [candleStatus, setCandleStatus] = useState<"loading" | "ready" | "delayed" | "unavailable">("loading");

  useEffect(() => {
    if (!el.current) return;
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
    line.current = c.addSeries(LineSeries, {
      color: "#ff6b13", lineWidth: 2, visible: false, priceLineVisible: true, priceLineStyle: LineStyle.Dotted, lastValueVisible: true,
      crosshairMarkerVisible: true,
    });
    markers.current = createSeriesMarkers(series.current, []);
    chart.current = c;
    return () => {
      markers.current = null;
      segMarkers.current = null;
      segSeries.current = [];
      lines.current = [];
      c.remove();
      chart.current = null;
      series.current = null;
      line.current = null;
    };
  }, []);

  useEffect(() => {
    const format = { type: "price" as const, precision: asset === "BTC" ? 0 : 2, minMove: asset === "BTC" ? 1 : 0.01 };
    chart.current?.timeScale().applyOptions({ secondsVisible: granularity < 60 });
    series.current?.applyOptions({ priceFormat: format });
    line.current?.applyOptions({ priceFormat: format });
  }, [asset, granularity]);

  useEffect(() => {
    series.current?.applyOptions({ visible: mode === "candle" });
    line.current?.applyOptions({ visible: mode === "line" });
  }, [mode]);

  const frameKey = `${asset}:${granularity}:${viewFrom === undefined ? "live" : Math.round(viewFrom / 1000)}:${viewTo === undefined ? "" : Math.round(viewTo / 1000)}`;

  useEffect(() => {
    framed.current = "";
    setBars(series.current, line.current, [], granularity);
  }, [asset, granularity, fromTicks]);

  useEffect(() => {
    if (!fromTicks || !ticks?.length) return;
    const span = setBars(series.current, line.current, toCandles(ticks, granularity), granularity, viewTo);
    setCandleStatus("ready");
    setLoaded((n) => n + 1);
    frame(chart.current, framed, frameKey, fit, span, focused);
  }, [ticks, fromTicks, granularity, fit, frameKey, viewTo, focused]);

  useEffect(() => {
    if (fromTicks) {
      setCandleStatus("loading");
      return;
    }
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    let hasData = false;
    setCandleStatus("loading");
    async function pull() {
      try {
        const candles = await loadCandles(asset as Exclude<Asset, "SIM">, granularity, 240, controller.signal);
        if (controller.signal.aborted || !series.current) return;
        if (!candles.length) throw new Error("No candles");
        const span = setBars(series.current, line.current, candles, granularity, viewTo);
        hasData = true;
        frame(chart.current, framed, frameKey, fit, span, focused);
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
  }, [asset, granularity, fit, fromTicks, frameKey, viewTo, focused]);

  useEffect(() => {
    const s = series.current;
    if (!s) return;
    lines.current.forEach((l) => s.removePriceLine(l));
    lines.current = levels.map((lv) =>
      s.createPriceLine({ price: lv.price, color: lv.color, lineWidth: 1, lineStyle: lv.solid ? LineStyle.Solid : LineStyle.Dashed, axisLabelVisible: true, title: lv.title }),
    );
    const keep = levels.filter((lv) => lv.fit).map((lv) => lv.price);
    const provider = keep.length
      ? (orig: () => { priceRange: { minValue: number; maxValue: number } } | null) => {
          const r = orig();
          if (!r) return r;
          return { ...r, priceRange: { minValue: Math.min(r.priceRange.minValue, ...keep), maxValue: Math.max(r.priceRange.maxValue, ...keep) } };
        }
      : undefined;
    s.applyOptions({ autoscaleInfoProvider: provider });
    line.current?.applyOptions({ autoscaleInfoProvider: provider });
  }, [levels]);

  useEffect(() => {
    const c = chart.current;
    if (!c) return;
    segSeries.current.forEach((sr) => c.removeSeries(sr));
    segSeries.current = [];
    segMarkers.current = null;
    segSeries.current = segments.map((sg) => {
      const from = snap(sg.from, granularity);
      const to = Math.max(snap(sg.to, granularity), from + granularity) as UTCTimestamp;
      const sr = c.addSeries(LineSeries, {
        color: sg.color, lineWidth: 2, priceLineVisible: false, lastValueVisible: true, title: sg.title,
        crosshairMarkerVisible: false, pointMarkersVisible: false, autoscaleInfoProvider: () => null,
        priceFormat: { type: "price", precision: asset === "BTC" ? 0 : 2, minMove: asset === "BTC" ? 1 : 0.01 },
      });
      sr.setData([{ time: from, value: sg.price }, { time: to, value: sg.price }]);
      return sr;
    });
    const first = segSeries.current[segSeries.current.length - 1];
    const end = segments[segments.length - 1];
    if (first && end) {
      const to = Math.max(snap(end.to, granularity), snap(end.from, granularity) + granularity) as UTCTimestamp;
      segMarkers.current = createSeriesMarkers(first, [{ time: to, position: "aboveBar", shape: "arrowDown", color: "#e8eaed", text: "Expiry" }]);
    }
  }, [segments, granularity, asset]);

  useEffect(() => {
    if (!segments.length) {
      setEdges((prev) => (prev.length ? [] : prev));
      return;
    }
    const measure = () => {
      const s = series.current;
      const box = el.current;
      const c = chart.current;
      if (!s || !box || !c) return;
      const plot = box.clientHeight - c.timeScale().height();
      const next: Edge[] = [];
      for (const sg of segments) {
        const y = s.priceToCoordinate(sg.price);
        if (y === null) continue;
        if (y < 0) next.push({ title: sg.title, price: sg.price, color: sg.color, up: true });
        else if (y > plot) next.push({ title: sg.title, price: sg.price, color: sg.color, up: false });
      }
      setEdges((prev) => (prev.length === next.length && prev.every((e, i) => e.title === next[i].title && e.up === next[i].up && e.price === next[i].price) ? prev : next));
    };
    measure();
    const id = setInterval(measure, 1000);
    return () => clearInterval(id);
  }, [segments]);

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
      {(["up", "down"] as const).map((dir) => {
        const list = edges.filter((e) => e.up === (dir === "up"));
        return list.length ? (
          <div key={dir} className={`chart-edges chart-edges-${dir}`}>
            {list.map((e) => (
              <span key={e.title} style={{ color: e.color }}>
                {e.title} {e.price.toFixed(asset === "BTC" ? 0 : 2)} {dir === "up" ? "↑" : "↓"}
              </span>
            ))}
          </div>
        ) : null;
      })}
      {candleStatus === "loading" || candleStatus === "unavailable" ? (
        <p className="candle-status" role="status">{candleStatus === "loading" ? (fromTicks ? "Waiting for live prices..." : "Loading candles...") : "Candle history unavailable. Retrying..."}</p>
      ) : (
        <span className="candle-source muted" role="status">
          {candleStatus === "delayed" ? "Candles delayed · " : ""}
          {SOURCE_LABEL[source]}
        </span>
      )}
    </>
  );
}
