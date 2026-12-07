# turbo.trade / Pango

Leverage on SOL and BTC that cannot be liquidated. Each position is a fully collateralized call spread (long) or put spread (short): the floor is checked only at expiry, so a wick through it does not close you out, and your max loss is the collateral you put in.

Built for the Solana Foundation Perps & Prediction Markets hackathon (submissions close Dec 8, 2026, 4pm ET).

This repository is a pnpm workspace rooted at this directory. The current product remains a paper-trading demo; the Anchor program and SDK are scaffolded but no program is deployed.

## Layout

```text
app/            Next.js 15 frontend (Perps, Bets, Leaderboard, Portfolio)
apps/api/       Hono API; currently exposes /health only
apps/worker/    Reserved for future indexing, settlement and hedge jobs
programs/pango/ Minimal Anchor 0.32.1 program scaffold
packages/sdk/   @pango/sdk built from the generated Anchor IDL and types
docs/           Product/spec documentation and screenshots
```

## Install

Use Node.js 24 or newer and pnpm 10.33.2:

```bash
pnpm install
```

## Run the frontend

```bash
pnpm --filter app dev
```

Open http://localhost:3000 and connect a devnet wallet (Phantom, Solflare or Backpack). Existing frontend environment configuration, including the optional Pyth-backed price path, still lives in `app/.env.example`.

## Run the API

```bash
pnpm dev:api
```

The API listens on `PORT` (default `3001`). Health check:

```bash
curl http://localhost:3001/health
# {"status":"ok"}
```

## Build the program and SDK

```bash
pnpm build:sdk
```

This runs `anchor build`, copies `target/idl/pango.json` and `target/types/pango.ts` into `packages/sdk/src/generated/`, then type-checks and emits `@pango/sdk` to `packages/sdk/dist/`. It requires a local Rust, Solana CLI and Anchor 0.32.1 toolchain. The scaffold program ID is not a production deployment.

For local deployment from a fresh checkout, run `pnpm build:program` once to generate an ignored local keypair, then `anchor keys sync` and `pnpm build:sdk` to align the program and SDK with that keypair. Do not use the generated local keypair for a shared deployment.

When the frontend or worker is ready to consume the SDK, add `"@pango/sdk": "workspace:*"` to that package's dependencies.

## Data sources

- `/api/prices`, `/api/candles`: live SOL/BTC prices and OHLC (Pyth when `PYTH_API_KEY` is configured, Coinbase otherwise).
- `/api/coins`: header marquee prices, 24h stats and token logos from CoinGecko (cached 60s).
- `/api/events`, `/api/leaderboard`, `/api/activity`: every open, close, settle and bet from connected wallets is appended to `app/.data/events.jsonl`; the leaderboard, live trades and open interest are computed from it. No seeded or example rows. This file store is the stand-in for the Helius indexer that will read the Anchor program.

## What is still paper

- Positions, bets and USDC balances are devnet paper trading (localStorage per wallet) using the exact pricing in `app/src/lib/pricing.ts`, until the Anchor program is deployed.
- Bets rounds (15m, 1h, daily close) are priced from the live price; the pm-AMM pool lands with the program.
