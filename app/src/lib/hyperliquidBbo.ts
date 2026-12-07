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
