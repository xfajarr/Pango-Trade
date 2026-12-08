use anchor_lang::prelude::*;

use crate::market::MARKET_COUNT;

#[account]
#[derive(InitSpace)]
pub struct Vault {
    pub admin: Pubkey,
    pub mint: Pubkey,
    pub total_locked: u64,
    pub side_locked: [u64; 2],
    pub paused: bool,
    /// Annualized volatility per `OracleMarket`, all refreshed together.
    pub vol_bps: [u32; MARKET_COUNT],
    pub vol_updated_at: i64,
}
