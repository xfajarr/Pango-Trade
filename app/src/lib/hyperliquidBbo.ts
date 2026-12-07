export interface SolQuote {
  time: number; // Exchange timestamp, Unix milliseconds.
  value: number;
}

function levelPrice(level: unknown): number {
  if (typeof level !== "object" || level === null || !("px" in level) || typeof level.px !== "string") return NaN;
  return Number(level.px);
}

export function midpointFromLevels(bidLevel: unknown, askLevel: unknown): number | null {
  const bid = levelPrice(bidLevel);
  const ask = levelPrice(askLevel);
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask < bid) return null;
  return bid + (ask - bid) / 2;
}

export function parseSolQuote(message: unknown): SolQuote | null {
  if (typeof message !== "string") return null;
  try {
    const { channel, data } = JSON.parse(message);
    if (channel !== "bbo" || data?.coin !== "SOL" || !Number.isSafeInteger(data.time) || data.time <= 0) return null;
    if (!Array.isArray(data.bbo) || data.bbo.length !== 2) return null;
    const value = midpointFromLevels(data.bbo[0], data.bbo[1]);
    return value === null ? null : { time: data.time, value };
  } catch {
    return null;
  }
}
