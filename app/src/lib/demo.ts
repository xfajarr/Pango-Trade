// Dev-only demo mode for walkthroughs and screenshots. On by default under `pnpm dev` (add ?demo=0
// to switch it off for the tab). It acts as a connected wallet so trades can be placed without
// Phantom, keeps its own paper balance, and never reports to the shared activity log.
// A real wallet always wins over it. Production builds never enable it.

export const DEMO_ADDRESS = "DemoTurbo7xKq9PaWa11etSo1anaDevnet1111111";

export function isDemo(): boolean {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") return false;
  try {
    const q = new URLSearchParams(window.location.search).get("demo");
    if (q !== null) sessionStorage.setItem("turbo:demo", q === "0" ? "0" : "1");
    return sessionStorage.getItem("turbo:demo") !== "0";
  } catch {
    return false;
  }
}
