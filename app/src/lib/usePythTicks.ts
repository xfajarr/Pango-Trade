"use client";

import { useEffect, useState } from "react";
import type { Asset } from "./pricing";
import type { Tick } from "./ticks";

const KEEP = 20_000;

interface StreamMessage {
  parsed?: { price: { price: string; expo: number; publish_time: number } }[];
}

export function usePythTicks(asset: Asset, enabled: boolean): Tick[] {
  const [ticks, setTicks] = useState<Tick[]>([]);
  useEffect(() => {
    setTicks([]);
    if (!enabled || asset === "SIM") return;
    let buf: Tick[] = [];
    let pending = false;
    const flush = () => {
      pending = false;
      if (buf.length > KEEP) buf = buf.slice(-KEEP);
      setTicks(buf.slice());
    };
    const es = new EventSource(`/api/pyth/stream?asset=${asset}`);
    es.onmessage = (e) => {
      try {
        const msg = JSON.parse(e.data) as StreamMessage;
        for (const u of msg.parsed ?? []) {
          const time = u.price.publish_time;
          const last = buf[buf.length - 1];
          if (last && time < last.time) continue;
          buf.push({ time, price: Number(u.price.price) * 10 ** u.price.expo });
        }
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
