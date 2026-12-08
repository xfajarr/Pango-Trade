use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Vault {
    pub admin: Pubkey,
    pub mint: Pubkey,
    pub total_locked: u64,
    pub side_locked: [u64; 2],
    pub paused: bool,
    pub sol_vol_bps: u32,
    pub vol_updated_at: i64,
}
