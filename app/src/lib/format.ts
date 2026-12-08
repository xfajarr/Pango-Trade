import type { Asset } from "./pricing";

const nf = (d: number) => new Intl.NumberFormat("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

export const usd = (n: number, d = 2) => (n < 0 ? "-" : "") + "$" + nf(d).format(Math.abs(n));
export const signedUsd = (n: number, d = 2) => (n >= 0 ? "+" : "-") + "$" + nf(d).format(Math.abs(n));
export const num = (n: number, d = 2) => nf(d).format(n);
export const pct = (n: number, d = 1) => (n >= 0 ? "+" : "") + (n * 100).toFixed(d) + "%";
export const px = (a: Asset, v: number) => (a === "BTC" ? usd(v, 0) : usd(v, 2));
export const assetLabel = (a: Asset) => (a === "SIM" ? "SOL·SIM" : a);
export const utcTime = (t: number) => new Date(t).toISOString().slice(11, 16) + " UTC";
export const shortDate = (t: number) => new Date(t).toUTCString().slice(5, 11);
export const shortAddr = (a: string) => a.slice(0, 4) + "…" + a.slice(-4);

export function countdown(ms: number) {
  if (ms <= 0) return "0s";
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  if (d) return `${d}d ${h}h`;
  if (h) return `${h}h ${String(m).padStart(2, "0")}m`;
  return `${m}m ${String(sec).padStart(2, "0")}s`;
}
