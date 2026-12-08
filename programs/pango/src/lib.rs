use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

mod error;
mod fade;
mod market;
mod oracle;
mod position;
mod sim;
pub mod spread;
mod vault;

pub use fade::*;
pub use market::{OracleMarket, MARKET_COUNT};
pub use position::*;
pub use sim::*;
pub use vault::*;

declare_id!("7ENCBUJDm1Pc12oK6pFZ3UvjRuDgTxLfFTwFmY6NqWZo");

#[program]
pub mod pango {
    use super::*;

    pub fn ping(_ctx: Context<Ping>) -> Result<()> {
        Ok(())
    }

    pub fn read_price(ctx: Context<ReadPrice>, market: OracleMarket) -> Result<u64> {
        oracle::read_price(
            &ctx.accounts.price_update,
            market,
            Clock::get()?.unix_timestamp,
        )
    }

    pub fn initialize_vault(ctx: Context<InitializeVault>) -> Result<()> {
        vault::initialize(ctx)
    }

    pub fn fund_vault(ctx: Context<ManageVault>, amount: u64) -> Result<()> {
        vault::fund(ctx, amount)
    }

    pub fn withdraw_vault(ctx: Context<ManageVault>, amount: u64) -> Result<()> {
        vault::withdraw(ctx, amount)
    }

    pub fn configure_perps(
        ctx: Context<ConfigurePerps>,
        paused: bool,
        vol_bps: [u32; MARKET_COUNT],
    ) -> Result<()> {
        position::configure(ctx, paused, vol_bps)
    }

    pub fn open_position(ctx: Context<OpenPosition>, args: OpenPositionArgs) -> Result<()> {
        position::open(ctx, args)
    }

    pub fn settle_position(ctx: Context<SettlePosition>) -> Result<()> {
        position::settle(ctx)
    }

    pub fn open_fade(
        ctx: Context<OpenFade>,
        nonce: u64,
        share_bps: u16,
        max_stake: u64,
    ) -> Result<()> {
        fade::open(ctx, nonce, share_bps, max_stake)
    }

    pub fn claim_fade(ctx: Context<ClaimFade>) -> Result<()> {
        fade::claim(ctx)
    }

    pub fn close_position(ctx: Context<ClosePosition>, min_payout: u64) -> Result<()> {
        position::close(ctx, min_payout)
    }

    pub fn init_sim_oracle(ctx: Context<InitSimOracle>, authority: Pubkey) -> Result<()> {
        sim::init(ctx, authority)
    }

    pub fn set_sim_prices(ctx: Context<SetSimPrices>, start: i64, prices: Vec<u64>) -> Result<()> {
        sim::set_prices(ctx, start, prices)
    }

    pub fn read_expiry_price(
        ctx: Context<ReadPrice>,
        market: OracleMarket,
        expiry: i64,
    ) -> Result<u64> {
        oracle::read_expiry_price(
            &ctx.accounts.price_update,
            market,
            expiry,
            Clock::get()?.unix_timestamp,
        )
    }
}

#[derive(Accounts)]
pub struct Ping {}

#[derive(Accounts)]
pub struct ReadPrice<'info> {
    pub price_update: Account<'info, PriceUpdateV2>,
}
