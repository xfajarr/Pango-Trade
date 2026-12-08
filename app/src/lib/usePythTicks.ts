"use client";

import { useEffect, useState } from "react";
import type { Asset, LiveAsset } from "./pricing";
import type { Tick } from "./ticks";

const KEEP_SECONDS = 3600;
const SAVE_SECONDS = 600;
const SAVE_EVERY_MS = 10_000;

interface StreamMessage {
  parsed?: { price: { price: string; expo: number; publish_time: number } }[];
}

interface Feed {
  ticks: Tick[];
  listeners: Set<(t: Tick[]) => void>;
  pending: boolean;
  saved: number;
}

const feeds = new Map<LiveAsset, Feed>();
const storageKey = (asset: LiveAsset) => `pango:pyth-ticks:${asset}`;

function restore(asset: LiveAsset): Tick[] {
  try {
    const raw = sessionStorage.getItem(storageKey(asset));
    const ticks = raw ? (JSON.parse(raw) as Tick[]) : [];
    const cutoff = Date.now() / 1000 - SAVE_SECONDS;
    return ticks.filter((t) => t.time >= cutoff);
  } catch {
    return [];
  }
}

function save(asset: LiveAsset, feed: Feed) {
  try {
    const cutoff = Date.now() / 1000 - SAVE_SECONDS;
    sessionStorage.setItem(storageKey(asset), JSON.stringify(feed.ticks.filter((t) => t.time >= cutoff)));
    feed.saved = Date.now();
  } catch {
  }
}

function start(asset: LiveAsset): Feed {
  const existing = feeds.get(asset);
  if (existing) return existing;
  const feed: Feed = { ticks: restore(asset), listeners: new Set(), pending: false, saved: Date.now() };
  feeds.set(asset, feed);
  const flush = () => {
    feed.pending = false;
    const cutoff = Date.now() / 1000 - KEEP_SECONDS;
    if (feed.ticks.length && feed.ticks[0].time < cutoff) feed.ticks = feed.ticks.filter((t) => t.time >= cutoff);
    const snapshot = feed.ticks.slice();
    feed.listeners.forEach((l) => l(snapshot));
    if (Date.now() - feed.saved > SAVE_EVERY_MS) save(asset, feed);
  };
  const es = new EventSource(`/api/pyth/stream?asset=${asset}`);
  es.onmessage = (e) => {
    try {
      const msg = JSON.parse(e.data) as StreamMessage;
      for (const u of msg.parsed ?? []) {
        const time = u.price.publish_time;
        const last = feed.ticks[feed.ticks.length - 1];
        if (last && time < last.time) continue;
        feed.ticks.push({ time, price: Number(u.price.price) * 10 ** u.price.expo });
      }
      if (!feed.pending) {
        feed.pending = true;
        setTimeout(flush, 500);
      }
    } catch {
    }
  };
  return feed;
}

export function usePythTicks(asset: Asset, enabled: boolean): Tick[] {
  const live = enabled && asset !== "SIM" ? (asset as LiveAsset) : null;
  const [ticks, setTicks] = useState<Tick[]>(() => (live ? (feeds.get(live)?.ticks.slice() ?? []) : []));
  useEffect(() => {
    if (!live) {
      setTicks([]);
      return;
    }
    const feed = start(live);
    setTicks(feed.ticks.slice());
    feed.listeners.add(setTicks);
    return () => {
      feed.listeners.delete(setTicks);
    };
  }, [live]);
  return ticks;
}
