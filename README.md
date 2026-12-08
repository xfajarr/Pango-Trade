<div align="center">
  <img src="docs/assets/pango-icon.png" width="120" alt="Pango logo" />

  <h1>Pango</h1>

  <p><strong>Perps that settle like predictions. No liquidation before expiry.</strong></p>

  <p>
    <a href="https://pangotrade.xyz"><img alt="Live app" src="https://img.shields.io/badge/app-pangotrade.xyz-ff6b13" /></a>
    <a href="https://api.pangotrade.xyz/health"><img alt="API" src="https://img.shields.io/badge/api-api.pangotrade.xyz-1f2937" /></a>
    <a href="https://explorer.solana.com/address/7ENCBUJDm1Pc12oK6pFZ3UvjRuDgTxLfFTwFmY6NqWZo?cluster=devnet"><img alt="Program on devnet" src="https://img.shields.io/badge/solana-devnet-9945ff" /></a>
    <img alt="Anchor 0.32.1" src="https://img.shields.io/badge/anchor-0.32.1-2563eb" />
    <img alt="Pyth oracle" src="https://img.shields.io/badge/oracle-Pyth-7c3aed" />
  </p>

  <p>
    <a href="https://pangotrade.xyz">Live app</a> |
    <a href="#try-it-in-2-minutes">Try it in 2 minutes</a> |
    <a href="#how-pango-works">How it works</a> |
    <a href="#architecture">Architecture</a> |
    <a href="#deployed-addresses">Addresses</a> |
    <a href="#local-development">Local development</a>
  </p>
</div>

---

## TL;DR

- Go long or short on **SOL, BTC or ETH** with up to 50x leverage, for a fixed round (15m, 1h, 4h, 1d).
- **No liquidation before expiry.** A wick through your floor does not close the trade; only the Pyth price at expiry counts.
- **You can still lose your whole stake.** Max loss is the stake, max profit is capped (about 3x the stake), and both are shown before you trade.
- Every position is a **fully collateralized call or put spread**. The vault locks the maximum payout on-chain when the trade opens, so winners are always paid.
- Live on **Solana devnet**, with a scripted **SOL Scenario** market that shows a whole round (wick, survival, settlement) in two minutes.

Built for the Solana Foundation **Perps & Prediction Markets** hackathon.

## The problem

| | Perps | Prediction markets | Pango |
| --- | --- | --- | --- |
| What is judged | The whole price path: one wick and you are liquidated | Only the end result | **Only the end result** |
| Payout | Scales with the move, unlimited | Fixed: right or wrong | **Scales with the move, capped** |
| Max loss | Your margin, often taken early by a wick | Your stake | **Your stake, known up front** |
| Time | Open-ended, with funding | A round with a deadline | **A round with a deadline, no funding** |

Perp traders can be right and still lose: a liquidation wick closes them out before the price comes back. Prediction markets avoid the wick but pay the same whether you are barely right or very right. Pango keeps the deadline of a prediction market and the scaled payout of a perp.

## How Pango works

A Pango **Long** is a call spread: long a call at the **floor**, short a call at the **cap**. A **Short** is the mirror put spread.

```
floor = entry × (1 − 1/L)        cap = entry × (1 + 3/L)        (long; mirrored for shorts)
payout at expiry = q × (clamp(price, floor, cap) − floor)
```

Example: Long SOL 10x from $60 → floor $54, cap $78.

| SOL price at expiry | What the trader receives |
| --- | --- |
| at or below $54 (floor) | $0, the whole stake is lost |
| between $54 and $78 | rises linearly with the price |
| at the breakeven (just above entry) | the stake back |
| at or above $78 (cap) | the maximum payout (about 4x the stake) |

The **cap is what makes it safe**: the maximum payout is finite, so the vault can lock it in full when the position opens. No margin, no margin calls, no liquidation. The **breakeven sits slightly beyond the entry** because the trader pays a 0.4% open fee and the option value of surviving wicks.

```mermaid
sequenceDiagram
  autonumber
  actor T as Trader
  participant P as Pango program
  participant V as Vault
  participant K as Keeper
  participant O as Pyth
  T->>P: open_position(market, side, leverage, round, stake)
  P->>O: read verified price
  P->>V: take stake, lock max payout
  Note over P,V: price can wick through the floor, nothing happens
  K->>O: fetch the update that covers the expiry second
  K->>P: settle_position (permissionless)
  P->>T: payout from the vault, to the owner only
```

The vault is the counterparty of every trade: it sells the spread, keeps the stake when the trader is wrong, and pays from the locked reserve when the trader is right. Traders can also **close early** (more than 60s before expiry) at the on-chain mark minus 1%, and other users can **Fade** a position, taking over part of the vault's side at the current price.

## Try it in 2 minutes

1. Open **https://pangotrade.xyz** and connect a devnet wallet (Phantom, Solflare or Backpack).
2. Click **Get 1,000 pangoUSD**. The faucet also tops up a little devnet SOL.
3. Pick the **SOL Scenario** market and press **Wick, then recovery**.
4. Open **Long 20x, 2m** right away.
5. Watch the price flush about 11% (a 10x perp would be liquidated), then recover. The keeper settles your position on-chain at expiry and the payout lands in your wallet.

SOL Scenario prices are published on-chain by the keeper from scripted scenarios (wick then recovery, short squeeze, rally past the cap, breakdown, fakeout, chop). Positions, payouts and settlement are real program transactions; the price is not market data.

## Architecture

```mermaid
flowchart LR
  U["Browser + wallet"] --> W["pango-web<br/>Next.js on Cloudflare"]
  W -->|"/api/rpc (server-side key, 2s cache)"| H["Helius devnet RPC"]
  W -->|"/api/pyth/stream"| HE["Pyth Hermes"]
  W -->|"/api/faucet, /api/sim"| A["pango-api<br/>Worker + Durable Object"]
  U -->|"sign transactions"| H
  H --> P["Pango program<br/>Anchor 0.32.1"]
  P --> PY["Pyth price accounts"]
  P --> S["Sim oracle"]
  K["pango-keeper<br/>Cloudflare Container"] -->|"vol, settle, claim, sim prices"| H
  K --> HE
  K --> A
```

| Component | Where | Responsibility |
| --- | --- | --- |
| `programs/pango` | Solana devnet | Vaults, positions, Fade, Pyth and sim oracles, fixed-point Black-Scholes pricing |
| `app/` → `pango-web` | https://pangotrade.xyz | Trading UI, RPC proxy with the key kept server-side, live Pyth chart stream |
| `apps/api/` → `pango-api` | https://api.pangotrade.xyz | Faucet (1,000 pangoUSD + 0.02 SOL per wallet per day) and the sim scenario schedule, in one Durable Object |
| `apps/worker/` → `pango-keeper` | https://keeper.pangotrade.xyz/status | Volatility refresh, settlement, Fade claims, sim price publishing; kept alive by a one-minute cron |
| `packages/sdk/` | Not deployed | IDL, types, market feeds, mints and PDA helpers shared by all of the above |

## Deployed addresses

| | Devnet address |
| --- | --- |
| Program `pango` | [`7ENCBUJDm1Pc12oK6pFZ3UvjRuDgTxLfFTwFmY6NqWZo`](https://explorer.solana.com/address/7ENCBUJDm1Pc12oK6pFZ3UvjRuDgTxLfFTwFmY6NqWZo?cluster=devnet) |
| pangoUSD mint (faucet dollar, 6 dp) | `FAwCjbkUKabtZeoEKo1LvUso7sU9ceehz4bd6TAhbvTE` |
| pangoUSD vault | `CBWQk7Gz8umWRtaRxXQZxDCYtjbip1bpdJjW3ryXdQLx` |
| Circle devnet USDC vault | `3hibjiye9g7fVFvoXvmsm2LuDVZK5VJGrFghJrBwo3LS` |
| Sim oracle (SOL Scenario) | `4C7KMcTExB9813Bx2tZZinZnRTNxF2pcNWjebwJopRtc` |
| Pyth SOL/USD feed | `7UVimffxr9ow1uXYxsr4LHAcV58mLzhmwaeKvJ1pjLiE` |
| Pyth BTC/USD feed | `4cSM2e6rvbGQUFiJbqytoVMi5GgghSMr8LwVrT9VPSPo` |
| Pyth ETH/USD feed | `42amVS4KgzR9rA28tkVYqVXjq9Qa8dcZQMbH5EYFX6XC` |

## Security and trust model

**What the program guarantees**

- **Fully collateralized.** Each position's maximum payout is locked in the vault when it opens; total locked is capped at 80% of the vault and each side at 40%.
- **Withdrawals cannot touch locked funds**, and **pausing never blocks settlement or early close**.
- **Exact-expiry settlement.** Live markets settle only on the fully verified Pyth update whose previous publish time is before expiry and whose publish time is at or after it, at most 60 seconds late. The settler cannot pick a better price, and there is no fallback to a spot price.
- **Market binding.** A position stores its market; live markets reject the sim oracle and the sim market rejects Pyth accounts. Payouts go only to the position owner.
- **Rounding favors solvency:** reserves round up, payouts round down.

**What is trusted, stated plainly**

- **Volatility is set by the keeper** from 7-day realized Hyperliquid candles (30% floor), refreshed every 10 minutes; the program refuses volatility older than 30 minutes.
- **Devnet trade-offs:** live markets accept Pyth prices up to 60s old because devnet sponsored feeds publish about every 20s (mainnet should return to 15s and post fresh Hermes updates); the SOL Scenario price is published by the keeper; settlement of live markets needs a Hermes API key.
- **The program is built for SBPFv3**, which devnet now requires; LiteSVM tests run the default build of the same source.
- Not audited. Devnet only.

## Liquidity and Phoenix

<details>
<summary><strong>Where the vault's edge comes from</strong></summary>

- 0.4% open fee and a 1% spread on early close.
- A volatility markup by round length (1.3× for 15m, 1.2× for 1h, 1.15× for 4h, 1.1× for 1d).
- The stakes of positions that end below their floor.

Each $1 of stake locks roughly $4 of vault capital, and the 40% per-side cap means a one-sided market fills a vault quickly. Netting longs against shorts is on the roadmap.
</details>

<details>
<summary><strong>Who fills the vault</strong></summary>

| Source | Why they join |
| --- | --- |
| Treasury seed | Proves the model with small position caps |
| Market-maker partner | Sells short-dated volatility to retail at a markup, hedges elsewhere |
| LPs (HLP / GLP style) | House edge with risk capped and visible on-chain |
| Faders | Take part of a position at the house price and keep the stake if the trader is wrong |

A junior tranche (treasury or market maker) takes losses first, so a senior LP tranche only loses once the junior is exhausted.
</details>

<details>
<summary><strong>Phoenix: hedging the vault's net delta (roadmap)</strong></summary>

The vault sums the delta of every open position per market and hedges only the **net** exposure with **post-only maker orders** on Phoenix perps, from a separate hedge treasury. User payouts never depend on the hedge: they are already locked on-chain.

Phoenix fees are 0.005% maker and 0.035% taker. In our Monte Carlo simulation (illustrative, not market data), hedging each $100 position at 50x with taker orders costs about $3.5 against $0.4 earned, while maker hedging of 4h to 1d rounds at 25 to 50x leaves the vault about $0.8 to 1.8 ahead per $100 of stake.

Pitch: *Pango turns no-liquidation demand into maker flow on Phoenix.*
</details>

## Tech stack

| Layer | Tools |
| --- | --- |
| Program | Rust, Anchor 0.32.1, `pyth-solana-receiver-sdk`, fixed-point (WAD) Black-Scholes |
| Tests | `cargo test`, LiteSVM with pinned devnet Pyth snapshots, Node test runner |
| Frontend | Next.js 15, React 19, Solana wallet adapter, lightweight-charts, liveline |
| Backend | Hono, Drizzle + Postgres (SIWS auth), Cloudflare Workers and Durable Objects |
| Keeper | Node 24, Pyth Solana receiver, Hermes historical updates, Cloudflare Containers |
| Infra | Cloudflare Workers, Durable Objects, Containers, Workers Builds (OpenNext), Helius RPC |

## Repository layout

```text
app/             Next.js frontend: Perps, Fade, Leaderboard, Portfolio, demo replay
apps/api/        Hono API: SIWS auth, devnet faucet, sim scenario schedule (Node and Workers entry)
apps/worker/     Devnet setup, keeper, smoke and e2e scripts, Cloudflare Container host
programs/pango/  Anchor program: vaults, positions, Fade, Pyth and sim oracles
packages/sdk/    @pango/sdk: generated IDL and types, feeds, mints, PDA helpers, sim scenarios
docs/            Spec and product flows
```

## Local development

**Prerequisites:** Node.js 24+, pnpm 10.33.2, Rust, Solana CLI and Anchor 0.32.1 (program work only), Docker (optional, for auth).

```bash
pnpm install
pnpm --filter @pango/sdk build                      # uses the committed IDL
pnpm --filter app dev                               # http://localhost:3000
```

<details>
<summary><strong>Build and test the program</strong></summary>

```bash
pnpm build:sdk                                      # anchor build + IDL sync + SDK
cargo test -p pango                                 # Rust unit tests
pnpm --filter @pango/sdk test:vault                 # LiteSVM: vaults, positions, Fade, sim market
pnpm --filter @pango/sdk test:oracle                # LiteSVM: pinned devnet Pyth snapshots
node --test app/src/lib/ticks.test.mjs              # chart candle aggregation

# devnet build (SBPFv3)
cargo build-sbf --manifest-path programs/pango/Cargo.toml --tools-version v1.58 --arch v3
```
</details>

<details>
<summary><strong>Run the API, faucet and keeper</strong></summary>

```bash
docker compose -p pango-siws up -d --build          # Postgres + migrations + API with SIWS auth on :3001
FAUCET_PATH=/path/to/pango-faucet.json pnpm dev:api # or the API alone, with the faucet

cp apps/worker/.env.example apps/worker/.env        # key paths, PYTH_API_KEY, PANGO_API_URL
pnpm --filter @pango/worker start                   # volatility, settlement, Fade claims, sim prices
pnpm --filter @pango/worker e2e                     # devnet: open, Fade, early close, claim
```

The keeper must stay running: without it volatility goes stale after 30 minutes (new positions are refused) and expired positions wait for settlement. Settlement is permissionless, so anyone holding the expiry price update can settle.
</details>

<details>
<summary><strong>Environment variables</strong></summary>

| Where | Variable | Purpose |
| --- | --- | --- |
| `app` (server) | `SOLANA_RPC_URL` | RPC behind `/api/rpc`; never use a `NEXT_PUBLIC_` prefix for it |
| `app` (server) | `PYTH_API_KEY`, `HERMES_URL` | Live Pyth chart stream |
| `app` (server) | `PANGO_API_ORIGIN` | Target of the `/api/auth`, `/api/faucet` and `/api/sim` rewrites |
| `app` (server) | `COINGECKO_PRO_API_KEY` | Optional market snapshots |
| `apps/api` | `FAUCET_SECRET` or `FAUCET_PATH`, `SOLANA_RPC_URL` | Devnet faucet |
| `apps/api` | `DATABASE_URL`, `AUTH_ORIGIN`, `AUTH_CHAIN_ID` | SIWS auth |
| `apps/worker` | `PANGO_ADMIN_SECRET` or `PANGO_ADMIN_PATH`, `PYTH_API_KEY`, `SOLANA_RPC_URL`, `PANGO_API_URL` | Keeper |
</details>

<details>
<summary><strong>Deployment and CI</strong></summary>

Each worker is connected to this repository with Cloudflare Workers Builds and redeploys on every push to `main`:

| Worker | Build command (repo root) | Deploy command |
| --- | --- | --- |
| `pango-web` | `pnpm install --frozen-lockfile && pnpm --filter @pango/sdk build && cd app && PANGO_API_ORIGIN=https://api.pangotrade.xyz pnpm exec opennextjs-cloudflare build` | `cd app && pnpm exec opennextjs-cloudflare deploy` |
| `pango-api` | `pnpm install --frozen-lockfile && pnpm --filter @pango/sdk build` | `cd apps/api && npx wrangler deploy` |
| `pango-keeper` | `pnpm install --frozen-lockfile && pnpm --filter @pango/sdk build` | `cd apps/worker && npx wrangler deploy` |

Runtime keys live only in Cloudflare (`wrangler secret put`), never in the build.
</details>

<details>
<summary><strong>Wallet sign-in (SIWS)</strong></summary>

The API authenticates a wallet with Sign In With Solana. The browser reaches it through a same-origin Next.js rewrite for `/api/auth/*`, so cookies stay first-party. Sign-in only proves wallet ownership; no transaction is sent. Challenges are single-use, session tokens are hashed, and profiles store only an ID, wallet address and timestamps. Auth is off on Cloudflare until a reachable Postgres is configured; trading does not require it.
</details>

## Testing status

| Check | Result |
| --- | --- |
| Rust unit tests (`cargo test -p pango`) | 27 passing |
| LiteSVM integration tests (vault, positions, Fade, sim market, oracle) | 26 passing |
| Devnet end to end | open, early close, Fade, Fade claim and keeper settlement verified for SOL, BTC, ETH and SOL Scenario |
| Chart candle aggregation (`ticks.test.mjs`) | passing |

## Roadmap

- Hedge the vault's net delta with maker orders on Phoenix perps.
- Senior and junior LP tranches; open faders and LPs after a public track record.
- Net long against short exposure to free vault capital.
- Volatility from Pyth Benchmarks and vault utilization instead of a keeper input.
- Mainnet beta with tight position caps; return the price age limit to 15s.

## Links

- Live app: https://pangotrade.xyz
- API health: https://api.pangotrade.xyz/health
- Keeper status: https://keeper.pangotrade.xyz/status
- Program on Solana Explorer: https://explorer.solana.com/address/7ENCBUJDm1Pc12oK6pFZ3UvjRuDgTxLfFTwFmY6NqWZo?cluster=devnet
- Spec: [`docs/spec-backend-smart-contract.md`](docs/spec-backend-smart-contract.md)
