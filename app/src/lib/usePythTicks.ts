"use client";

import { useEffect, useState } from "react";
import type { Asset } from "./pricing";
import type { Tick } from "./ticks";

const KEEP = 3600;

interface StreamMessage {
  parsed?: { price: { price: string; expo: number; publish_time: number } }[];
}

export function usePythTicks(asset: Asset, enabled: boolean): Tick[] {
  const [ticks, setTicks] = useState<Tick[]>([]);
  useEffect(() => {
    setTicks([]);
    if (!enabled || asset === "SIM") return;
    const seen = new Map<number, number>();
    let pending = false;
    const flush = () => {
      pending = false;
      const times = [...seen.keys()].sort((a, b) => a - b).slice(-KEEP);
      setTicks(times.map((time) => ({ time, price: seen.get(time)! })));
    };
    const es = new EventSource(`/api/pyth/stream?asset=${asset}`);
    es.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data) as StreamMessage;
        for (const u of msg.parsed ?? []) seen.set(u.price.publish_time, Number(u.price.price) * 10 ** u.price.expo);
        if (seen.size > KEEP * 1.2) for (const t of [...seen.keys()].sort((a, b) => a - b).slice(0, seen.size - KEEP)) seen.delete(t);
        if (!pending) {
          pending = true;
          setTimeout(flush, 500);
        }
      } catch {
      }
    };
    return () => es.close();
  }, [asset, enabled]);
  return ticks;
}
