"use client";

import { useEffect, useState } from "react";
import { parseSolQuote } from "./hyperliquidBbo";

export const SOL_LIVE_WINDOW_SECONDS = 60;

const ENDPOINT = "wss://api.hyperliquid.xyz/ws";
const CHECK_MS = 1_000;
const STALE_MS = 10_000;
const RECONNECT_MAX_MS = 15_000;
const POINT_BUCKET_MS = 125;

export interface SolLivePoint {
  time: number; // seconds since epoch, 0.125s resolution
  value: number;
}

type SolBboState = "connecting" | "live" | "delayed";

export function useSolBbo(): { points: SolLivePoint[]; state: SolBboState } {
  const [points, setPoints] = useState<SolLivePoint[]>([]);
  const [state, setState] = useState<SolBboState>("connecting");
  useEffect(() => {
    let socket: WebSocket | undefined;
    let retry: ReturnType<typeof setTimeout> | undefined;
    let watchdog: ReturnType<typeof setInterval> | undefined;
    let disposed = false;
    let retryMs = CHECK_MS;
    let lastTime = 0;
    let lastReceived = 0;
    let restart = true;
    let buffer: SolLivePoint[] = [];
    let frame: number | undefined;
    function publish() {
      frame = undefined;
      if (disposed) return;
      setPoints([...buffer]);
      setState("live");
    }
    function connect() {
      if (disposed) return;
      lastReceived = performance.now();
      socket = new WebSocket(ENDPOINT);
      const current = socket;
      current.onopen = () => current.send(JSON.stringify({ method: "subscribe", subscription: { type: "bbo", coin: "SOL" } }));
      current.onmessage = ({ data }) => {
        const quote = parseSolQuote(data);
        if (disposed || !quote || quote.time < lastTime || Math.abs(Date.now() - quote.time) > STALE_MS) return;
        if (restart || quote.time - lastTime > STALE_MS) buffer = [];
        restart = false;
        lastReceived = performance.now();
        lastTime = quote.time;
        retryMs = CHECK_MS;
        const point = { time: Math.floor(quote.time / POINT_BUCKET_MS) * POINT_BUCKET_MS / 1000, value: quote.value };
        if (buffer.at(-1)?.time === point.time) buffer[buffer.length - 1] = point;
        else buffer.push(point);
        while (buffer[0].time < point.time - 2 * SOL_LIVE_WINDOW_SECONDS) buffer.shift();
        frame ??= requestAnimationFrame(publish);
      };
      current.onerror = () => current.close();
      current.onclose = () => {
        clearInterval(watchdog);
        if (frame !== undefined) cancelAnimationFrame(frame);
        frame = undefined;
        if (disposed) return;
        restart = true;
        setState("delayed");
        retry = setTimeout(connect, retryMs);
        retryMs = Math.min(retryMs * 2, RECONNECT_MAX_MS);
      };
      watchdog = setInterval(() => {
        if (performance.now() - lastReceived >= STALE_MS) current.close();
      }, CHECK_MS);
    }
    connect();
    return () => {
      disposed = true;
      clearTimeout(retry);
      clearInterval(watchdog);
      if (frame !== undefined) cancelAnimationFrame(frame);
      if (socket) {
        socket.onclose = null;
        socket.close();
      }
    };
  }, []);
  return { points, state };
}
