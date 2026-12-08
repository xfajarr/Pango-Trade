// Dev-only paper mode for walkthroughs and screenshots: add ?demo=1 (and ?demo=0 to leave it).
// It acts as a connected wallet so trades can be placed without Phantom, keeps its own paper
// balance, and never touches the chain. Without it the app trades on devnet.
// A real wallet always wins over it. Production builds never enable it.

import { readPangoStorage } from "./storage";

// Storage identity for saved demo books predating the rename; not user-visible.
export const DEMO_ADDRESS = "DemoTurbo7xKq9PaWa11etSo1anaDevnet1111111";

export function isDemo(): boolean {
  if (process.env.NODE_ENV === "production" || typeof window === "undefined") return false;
  try {
    const q = new URLSearchParams(window.location.search).get("demo");
    if (q !== null) sessionStorage.setItem("pango:demo", q === "0" ? "0" : "1");
    return readPangoStorage(sessionStorage, "demo") === "1";
  } catch {
    return false;
  }
}
