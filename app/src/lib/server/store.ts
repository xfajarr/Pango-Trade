import "server-only";
import { promises as fs } from "fs";
import path from "path";
import type { TradeEvent } from "../types";

// Append-only event log of real trades made in the app, one JSON line per event.
// Stand-in for the Helius-webhook indexer that will read the Anchor program later.
// On Vercel the deploy is read-only except /tmp, which is per-instance and wiped on cold starts:
// fine for a devnet demo feed, but a real indexer/DB replaces this before mainnet.
const DIR = process.env.PANGO_DATA_DIR || process.env.TURBO_DATA_DIR || (process.env.VERCEL ? "/tmp/turbo-data" : path.join(process.cwd(), ".data"));
const FILE = path.join(DIR, "events.jsonl");

let memo: TradeEvent[] | null = null;
let writing: Promise<void> = Promise.resolve();

export async function readEvents(): Promise<TradeEvent[]> {
  if (memo) return memo;
  try {
    const raw = await fs.readFile(FILE, "utf8");
    memo = raw.split("\n").filter(Boolean).map((l) => JSON.parse(l) as TradeEvent);
  } catch {
    memo = [];
  }
  return memo;
}

export async function appendEvent(e: TradeEvent) {
  const all = await readEvents();
  if (all.some((x) => x.key === e.key)) return false; // idempotent per event key
  all.push(e);
  writing = writing.then(async () => {
    await fs.mkdir(DIR, { recursive: true });
    await fs.appendFile(FILE, JSON.stringify(e) + "\n");
  });
  await writing;
  return true;
}
