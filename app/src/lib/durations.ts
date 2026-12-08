// Position lengths the order panel offers. `days` feeds pricing and expiry.
// maxLev keeps the floor at least ~2.5 normal moves away for that length.
export const DURATIONS = [
  { label: "15m", days: 0.25 / 24, maxLev: 50 },
  { label: "1h", days: 1 / 24, maxLev: 25 },
  { label: "4h", days: 4 / 24, maxLev: 20 },
  { label: "1d", days: 1, maxLev: 10 },
] as const;

// Lengths offered before; still valid for positions opened back then.
const LEGACY = [
  { label: "3d", days: 3, maxLev: 10 },
  { label: "7d", days: 7, maxLev: 10 },
];

export const SIM_DURATIONS = [{ label: "2m", days: 120 / 86400, maxLev: 50 }] as const;

const ALL = [...DURATIONS, ...SIM_DURATIONS, ...LEGACY];
const find = (days: unknown) => (typeof days === "number" ? ALL.find((x) => Math.abs(x.days - days) < 1e-9) : undefined);

export const MAX_LEV = Math.max(...DURATIONS.map((d) => d.maxLev));
export const isDuration = (d: unknown) => !!find(d);
export const maxLevFor = (days: number) => find(days)?.maxLev ?? 10;

export const durLabel = (days: number) =>
  find(days)?.label ?? (days < 1 / 1440 ? `${Math.round(days * 86400)}s` : days < 1 / 24 ? `${Math.round(days * 1440)}m` : days < 1 ? `${Math.round(days * 24)}h` : `${days}d`);
