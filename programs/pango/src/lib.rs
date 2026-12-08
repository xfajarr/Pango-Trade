use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

mod market;
mod oracle;
pub mod spread;

pub use market::OracleMarket;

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
