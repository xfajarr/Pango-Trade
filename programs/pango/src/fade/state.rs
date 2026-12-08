use anchor_lang::prelude::*;

#[account]
#[derive(InitSpace)]
pub struct Fade {
    pub position: Pubkey,
    pub fader: Pubkey,
    pub nonce: u64,
    pub share_bps: u16,
    pub stake: u64,
    pub premium: u64,
    pub claimed: bool,
    pub payout: u64,
}
