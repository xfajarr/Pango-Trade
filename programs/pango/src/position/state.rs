use anchor_lang::prelude::*;

use crate::spread::SpreadSide;
use crate::OracleMarket;

#[account]
#[derive(InitSpace)]
pub struct Position {
    pub owner: Pubkey,
    pub vault: Pubkey,
    pub nonce: u64,
    pub market: OracleMarket,
    pub side: SpreadSide,
    pub leverage: u8,
    pub duration_index: u8,
    pub collateral: u64,
    pub fee: u64,
    pub entry_price: u64,
    pub floor: u64,
    pub cap: u64,
    pub quantity_nanos: u64,
    pub reserve: u64,
    pub expiry: i64,
    pub settled: bool,
    pub settlement_price: u64,
    pub payout: u64,
    pub closed_early: bool,
    pub filled_bps: u16,
    pub claimed_bps: u16,
    pub fade_claims_locked: u64,
}
