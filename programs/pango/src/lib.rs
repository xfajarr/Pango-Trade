use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::PriceUpdateV2;

mod oracle;

declare_id!("7ENCBUJDm1Pc12oK6pFZ3UvjRuDgTxLfFTwFmY6NqWZo");

#[program]
pub mod pango {
    use super::*;

    pub fn ping(_ctx: Context<Ping>) -> Result<()> {
        Ok(())
    }

    pub fn read_sol_price(ctx: Context<ReadSolPrice>) -> Result<u64> {
        oracle::read_sol_price(&ctx.accounts.price_update, Clock::get()?.unix_timestamp)
    }
}

#[derive(Accounts)]
pub struct Ping {}

#[derive(Accounts)]
pub struct ReadSolPrice<'info> {
    pub price_update: Account<'info, PriceUpdateV2>,
}
