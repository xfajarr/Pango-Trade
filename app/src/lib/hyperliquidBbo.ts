export interface SolQuote {
  time: number; // Exchange timestamp, Unix milliseconds.
  value: number;
}

export function parseSolQuote(message: unknown): SolQuote | null {
  if (typeof message !== "string") return null;
  try {
    const { channel, data } = JSON.parse(message);
    if (channel !== "bbo" || data?.coin !== "SOL" || !Number.isSafeInteger(data.time) || data.time <= 0) return null;
    if (!Array.isArray(data.bbo) || data.bbo.length !== 2) return null;
    const [bid, ask] = data.bbo.map((level: { px?: unknown } | null) => (typeof level?.px === "string" ? Number(level.px) : NaN));
    if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask < bid) return null;
    return { time: data.time, value: bid + (ask - bid) / 2 };
  } catch {
    return null;
  }
}
