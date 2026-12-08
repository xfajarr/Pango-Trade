# Pango

Leverage on SOL and BTC that cannot be liquidated. Each position is a fully collateralized call spread (long) or put spread (short): the floor is checked only at expiry, so a wick through it does not close you out, and your max loss is the collateral you put in.

Built for the Solana Foundation Perps & Prediction Markets hackathon (submissions close Dec 8, 2026, 4pm ET).

This repository is a pnpm workspace rooted at this directory. The program is live on Solana devnet and the app trades against it by default (`?demo=1` keeps the old paper mode).

## Devnet deployment

| | Address |
| --- | --- |
| Program `pango` | `7ENCBUJDm1Pc12oK6pFZ3UvjRuDgTxLfFTwFmY6NqWZo` |
| pangoUSD mint (faucet dollar, 6 dp) | `FAwCjbkUKabtZeoEKo1LvUso7sU9ceehz4bd6TAhbvTE` |
| pangoUSD vault | `CBWQk7Gz8umWRtaRxXQZxDCYtjbip1bpdJjW3ryXdQLx` |
| Circle devnet USDC vault | `3hibjiye9g7fVFvoXvmsm2LuDVZK5VJGrFghJrBwo3LS` |
| Sim oracle (SolSim market) | `4C7KMcTExB9813Bx2tZZinZnRTNxF2pcNWjebwJopRtc` |
| Pyth sponsored feeds (SOL, BTC, ETH) | `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE`, `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo`, `42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC` |

Markets: SOL, BTC and ETH on live Pyth prices (15m, 1h, 4h, 1d), plus **SolSim**, a demo market whose price the keeper publishes on-chain from scripted scenarios (wick then recovery, rally past the cap, breakdown, chop) around the live SOL price. SolSim positions are real on-chain positions in the same vault, last 2 minutes, and settle on the price recorded for their expiry second, so the whole flow is visible in minutes.

Verified on devnet: open, early close, Fade, Fade claim, and keeper settlement for SOL, BTC, ETH and SolSim (`pnpm --filter @pango/worker e2e` reruns open, Fade, close and claim).

Devnet trade-offs, stated plainly:

- Live markets accept Pyth prices up to 60s old, because devnet sponsored feeds publish about every 20s. Mainnet should go back to 15s and post fresh Hermes updates.
- Volatility is set by the keeper from 7-day realized Hyperliquid candles (floor 30%), refreshed every 10 minutes; the program rejects volatility older than 30 minutes.
- Settlement of live markets needs a Hermes API key (historical updates); SolSim prices are published by the keeper and are not market data.
- The program is built for SBPFv3 (`cargo build-sbf --manifest-path programs/pango/Cargo.toml --tools-version v1.58 --arch v3`), which devnet now requires; LiteSVM tests run the default build of the same source.

## Layout

```text
app/            Next.js 15 frontend (Perps, Bets, Leaderboard, Portfolio)
apps/api/       Hono API; currently exposes /health only
apps/worker/    Devnet setup, keeper (volatility, settlement, Fade claims, sim prices), smoke and e2e scripts
programs/pango/ Anchor 0.32.1 program: vault, positions, Fade, Pyth and sim oracles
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

Open http://localhost:3000 and connect a devnet wallet (Phantom, Solflare or Backpack). Market prices work without keys (Hyperliquid midpoint fallback); to prefer CoinGecko Analyst instead, set `COINGECKO_PRO_API_KEY` in gitignored `app/.env.local` and restart (see `app/.env.example`); check `curl -fsS http://localhost:3000/api/prices`.

## Run the API

```bash
pnpm dev:api
```

The API listens on `PORT` (default `3001`). Health check:

```bash
curl http://localhost:3001/health
# {"status":"ok"}
```

## Wallet sign-in (SIWS)

The API can authenticate a wallet with Sign In With Solana. The browser talks to the API through a same-origin Next.js rewrite for `/api/auth/*`, so cookies stay first-party.

Local backend with Docker Compose (OrbStack or Docker Desktop):

```bash
docker compose -p pango-siws up -d --build
```

This starts Postgres, runs the reviewed Drizzle migrations as a one-shot `migrate` service, then starts the API on `127.0.0.1:3001` by default. If port 3001 is already taken on the host, publish another port instead:

```bash
API_HOST_PORT=4301 docker compose -p pango-siws up -d
```

Then run the frontend on the host with the API origin pointed at the published port:

```bash
PANGO_API_ORIGIN=http://127.0.0.1:3001 pnpm --filter app dev --port 3000
```

If you used the `API_HOST_PORT` override above, change the URL accordingly (for example `http://127.0.0.1:4301`).

Open http://localhost:3000/perps?demo=0 (the API only accepts this Origin), click **Connect wallet** and choose a wallet. Approve the connection if your wallet asks, then sign the SIWS message when prompted. If you decline, you can retry from the wallet menu. Refreshing or auto-reconnecting never requests a signature. **Sign out** clears the session. Disconnect also revokes the Pango session before disconnecting the wallet. Sign-in only proves wallet ownership — no transaction is sent and no RPC call is required. User profiles store only an ID, wallet address and timestamps; session tokens are hashed.

The header shows the connected wallet's Devnet SOL and devnet USDC (`4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU`) balances; the header icons are the [Solana logomark mirrored by React Web3 Icons](https://cdn.jsdelivr.net/npm/react-web3-icons@5.1.0/dist/svg/chain/Solana.svg) and the [Circle USDC logo via Wikimedia](https://upload.wikimedia.org/wikipedia/commons/4/4a/Circle_USDC_Logo.svg), vendored under `app/public/`.

`PANGO_API_ORIGIN` is server-only and never shipped to the browser. In deployments set it to the API origin and set `AUTH_ORIGIN` on the API to the app's HTTPS origin (the API rejects non-localhost HTTP origins). Do not share sessions between preview and production.

The host `pnpm dev:api` still works for a health-check-only API, or for auth if `DATABASE_URL` and `AUTH_ORIGIN` are set and `pnpm --filter @pango/api db:migrate` has run against that database. API integration tests run against a dedicated disposable database via `TEST_DATABASE_URL`; test schemas are left in that database. Never reset a shared database to make a migration pass.

For maintainers: `apps/api/src/app.ts` only composes the app (`/health`, `/ready`, the `/api/auth` mount and shared JSON errors); `apps/api/src/index.ts` owns process lifecycle and graceful shutdown. Auth lives under `apps/api/src/auth/`: `routes.ts` (HTTP handlers, cookies and Zod input schemas from `input.ts`), `siws.ts` (SIWS messages, cookie tokens, canonical encoding and signature verification — no Hono/Postgres), `store.ts` (Drizzle queries, transactions and rate limits) and `config.ts` (env normalizers). The typed schema is `apps/api/src/db/schema.ts`; reviewed SQL lives in `apps/api/drizzle/` (regenerate with `pnpm --filter @pango/api db:generate`, review before committing). The initial migration adopts a fresh database or the exact legacy auth schema only — it does not repair arbitrary schema drift. The worker service and ingress remain out of scope.

## Build the program and SDK

```bash
pnpm build:sdk
```

This runs `anchor build`, copies `target/idl/pango.json` and `target/types/pango.ts` into `packages/sdk/src/generated/`, then type-checks and emits `@pango/sdk` to `packages/sdk/dist/`. It requires a local Rust, Solana CLI and Anchor 0.32.1 toolchain. The program ID is the devnet deployment; it is not a mainnet deployment.

For local deployment from a fresh checkout, run `pnpm build:program` once to generate an ignored local keypair, then `anchor keys sync` and `pnpm build:sdk` to align the program and SDK with that keypair. Do not use the generated local keypair for a shared deployment.

When the frontend or worker is ready to consume the SDK, add `"@pango/sdk": "workspace:*"` to that package's dependencies.

The read-only `read_price(market)` instruction reads fully verified Pyth Core SOL/USD and BTC/USD prices and returns a `u64` in 6-decimal USD units, rounded down. The program picks the expected feed, not the caller. Both markets enforce a 15-second age limit, 2-second future skew, and a 1% confidence limit. To add a market, append an `OracleMarket` variant in `programs/pango/src/market.rs`, map it to its official feed ID in `programs/pango/src/oracle/config.rs`, and test that mismatched price accounts are rejected.

On devnet, the shard-0 price-update accounts (`7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` for SOL/USD, `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` for BTC/USD) are readable through the public RPC with no Hermes key — and are rejected when older than 60s. Hermes access for historical or push data needs its own credential, but nothing paid is required for this stage.

Run the SBF integration tests with `pnpm build:program` followed by `pnpm --filter @pango/sdk test:oracle`. LiteSVM loads the compiled binary and pinned public Devnet Pyth account snapshots (recorded at slot 530696549), with the clock set to the snapshot time. The suite runs offline and never deploys or posts an oracle update.

`read_expiry_price(market, expiry)` is the shared settlement gate for Perps and Fade: it accepts only the fully verified Pyth update that first covers the expiry — previous publish time strictly before expiry, publish time at or after it, and at most 60 seconds late. Keeper delay is fine, but a publish ahead of the chain clock or later than the cap is rejected, and there is no fallback to a latest or paper price. It only reads; it does not open, settle, or move tokens, and real position instructions will bind expiry and market from on-chain state rather than transaction arguments.

The Rust `spread` module computes fixed-point entry quotes, capped long/short payouts, and maximum reserves. Oracle prices and collateral use 6 decimals; quantity uses 9. Reserve rounds up and settlement payout rounds down.

Perps Devnet vault instructions: `initialize_vault`, `fund_vault`, `withdraw_vault`. Initialization requires the program upgrade authority and the canonical Devnet USDC mint. The token account is PDA-controlled; withdrawals cannot spend `total_locked`. After `pnpm build:program`, run the LiteSVM tests with `pnpm --filter @pango/sdk test:vault`.

For SOL Perps, `configure_perps` sets a time-limited volatility input and can pause new positions. `open_position` quotes the spread and reserves its full capped payout. Anyone can call `settle_position` with the verified Pyth update covering expiry; funds go only to the position owner's USDC account. If the exact update cannot be sourced, settlement waits rather than substituting a spot price.

The owner can `close_position` more than 60 seconds before expiry. It requires a fresh Pyth price and current volatility and pays the on-chain mark minus 1%, rounded down. `min_payout` bounds slippage. Early close and expiry settlement both work while new entries are paused.

`open_fade` lets a third party take over a basis-point share of an active position. The fader deposits the difference between their share of the reserve and of the current mark, each rounded down. After expiry settlement or early close, anyone can call `claim_fade` to pay the fader their share of the reserve minus the actual trader payout. The vault keeps pending claims locked, and the last claim releases rounding dust. Position and Fade accounts remain as receipts; their nonces cannot be reused. These instructions are tested in LiteSVM and on devnet.

## Data sources

- `/api/prices`: BTC/ETH/SOL snapshots. CoinGecko Analyst (`COINGECKO_PRO_API_KEY`) is preferred when configured; otherwise (or when an Analyst quote is missing/stale) each symbol falls back to a real Hyperliquid L2 best-bid/ask midpoint, and every quote carries its own `source` and `publishTime`. A quote is fresh for 90s; if both upstreams fail the route keeps last-known values (stale, still timestamped) or returns 503. These simulated marks drive paper positions — on-chain settlement design is unchanged.
- `/api/candles`: OHLC history from the Hyperliquid perp feed (`candleSnapshot`, refreshed roughly every 15s in the chart; `6h` bars are built from three 2h bars server-side). It is a snapshot feed, not a websocket or tick stream.
- `/api/coins`: 24h stats and token logos from the CoinGecko demo tier (cached 60s), independent of the price feed.
- `/api/events`, `/api/leaderboard`, `/api/activity`: every open, close, settle and bet from connected wallets is appended to `app/.data/events.jsonl`; the leaderboard, live trades and open interest are computed from it. No seeded or example rows. This file store is the stand-in for the Helius indexer that will read the Anchor program.

## Cloudflare deployment

| Worker | Domain | What runs |
| --- | --- | --- |
| `pango-web` (`app/`, OpenNext) | https://pangotrade.xyz | Next.js app, `/api/rpc` proxy (server-only `SOLANA_RPC_URL`), `/api/pyth/stream` (server-only `PYTH_API_KEY`) |
| `pango-api` (`apps/api/`) | https://api.pangotrade.xyz | Hono app in one Durable Object: faucet (`FAUCET_SECRET`) and the sim scenario schedule; auth is off until a reachable Postgres is configured |
| `pango-keeper` (`apps/worker/`) | https://keeper.pangotrade.xyz/status | Cloudflare Container running the keeper (`PANGO_ADMIN_SECRET`, `PYTH_API_KEY`, `SOLANA_RPC_URL`), kept alive by a one-minute cron |

`.github/workflows/deploy.yml` deploys whichever of the three changed on every push to `main` (or on manual dispatch). It needs the repository secrets `CLOUDFLARE_API_TOKEN` (Edit Cloudflare Workers template) and `CLOUDFLARE_ACCOUNT_ID`. Runtime keys live only in Cloudflare (`wrangler secret put`), never in the build.

## Run the keeper and faucet

```bash
cp apps/worker/.env.example apps/worker/.env   # fill key paths and PYTH_API_KEY
pnpm --filter @pango/worker start              # volatility, settlement, Fade claims, sim prices
FAUCET_PATH=/path/to/pango-faucet.json pnpm dev:api   # POST /api/faucet: 1,000 pangoUSD + 0.02 SOL, once a day
```

The keeper must stay running: without it volatility goes stale after 30 minutes (new positions are refused) and expired positions wait for settlement. Settlement is permissionless, so anyone holding the expiry price update can settle.

## What is still paper

- `?demo=1` paper mode and the `/demo` replay page; leaderboard and activity in on-chain mode come from program accounts.
- Bets rounds (15m, 1h, daily close) are priced from the live price; the pm-AMM pool lands with the program.
