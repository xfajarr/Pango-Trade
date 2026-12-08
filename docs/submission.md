# Short Description

Pango: perps that settle like predictions. Up to 50x on SOL, BTC and ETH with no liquidation before expiry. Every trade is a fully collateralized spread priced on-chain and settled on the Pyth price at expiry. Live on Solana devnet.

# Full Description

## Pango: perps that settle like predictions

Leverage on SOL, BTC and ETH that cannot be liquidated before expiry. You pick long or short, leverage and a round (15m, 1h, 4h, 1d). Your stake is your maximum loss, profit is capped at about 3x, and only the oracle price at expiry decides the payout. A wick through your floor does nothing.

**Live app:** https://pangotrade.xyz
**Program (devnet):** `7ENCBUJDm1Pc12oK6pFZ3UvjRuDgTxLfFTwFmY6NqWZo`

### The problem

- **Perps punish being right too early.** One wick through your liquidation price closes the trade, even when price ends where you said.
- **Prediction markets pay a flat amount.** Being very right pays the same as being barely right.

Pango sits between the two: the round structure of a prediction market with a payout that scales like a perp.

### How it works

- A long is a **call spread** and a short is a **put spread**. Payout at expiry = quantity x (price clamped between floor and cap, minus floor).
- The **vault** is the counterparty. At open it locks the full maximum payout on-chain, so there is no margin, no margin call and no liquidation.
- Pricing is Black-Scholes in fixed-point inside the program. The vault earns a 0.4% open fee, a 1% early-close spread and a volatility markup.
- Settlement accepts only the single Pyth update that first covers the expiry second (`prev_publish_time < expiry <= publish_time`, at most 60s late), so no one can choose the price. Anyone can settle; payouts go only to the owner.
- Vault guards: 80% max utilization, 40% per side, withdrawals cannot touch locked funds, and pause never blocks settlement.
- **Fade:** other users can take over part of the vault's side of an open position at the on-chain price.

### Try it in 2 minutes

1. Open https://pangotrade.xyz and connect a devnet wallet.
2. Click **Get 1,000 pangoUSD** (the faucet adds a little devnet SOL).
3. Choose **SOL Scenario** and press **Wick, then recovery**.
4. Open a **Long 20x, 2m** round.
5. Watch a 12% flush that would liquidate a 10x perp, then the recovery. The keeper settles on-chain and the payout lands in your wallet.

SOL Scenario is a demo market whose price the keeper publishes on-chain from scripted scenarios. Positions, payouts and settlement are real program transactions.

### Architecture

- **Anchor program** on Solana devnet (SBPFv3): vaults, positions, Fade, Pyth and sim oracles.
- **Web** on Cloudflare Workers (Next.js via OpenNext) with an RPC proxy that keeps the Helius key server-side and live Pyth charts.
- **API** in a Cloudflare Durable Object: devnet faucet and the scenario schedule, rate limited per IP.
- **Keeper** on Cloudflare Containers: refreshes volatility, settles expired positions with Hermes historical updates, publishes sim prices and pays Fade claims.

### Verified on devnet

Open, early close, Fade, Fade claim and keeper settlement for SOL, BTC, ETH and SOL Scenario. 27 Rust tests and 26 LiteSVM tests pass, including oracle rules on real devnet Pyth snapshots.

### Liquidity and Phoenix

The vault can be funded by a treasury seed, market makers, HLP-style LPs and faders, with junior and senior tranches so LPs know exactly which losses reach them. Every position's risk is locked and visible on-chain.

Next we hedge only the vault's **net delta** on Phoenix perps with post-only maker orders. In our simulation, taker hedging loses money at 50x while maker hedging (0.005%) keeps the vault profitable. Pango turns no-liquidation demand into maker flow on Phoenix, and user payouts never depend on the hedge.

### Honest trade-offs (devnet)

- Live markets accept Pyth prices up to 60s old because devnet sponsored feeds publish about every 20s; mainnet returns to 15s with fresh Hermes updates.
- Volatility is set by the keeper from 7-day realized prices (floor 30%).
- SOL Scenario prices come from the keeper, not the market.

### Roadmap

Phoenix net-delta hedge, LP tranches, long and short netting to cut locked capital, volatility from Pyth Benchmarks, then a capped mainnet beta.
