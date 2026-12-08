use anchor_lang::{prelude::Pubkey, pubkey};

pub(crate) const VAULT_SEED: &[u8] = b"vault";
pub(crate) const VAULT_TOKEN_SEED: &[u8] = b"vault_token";
pub(super) const DEVNET_USDC_MINT: Pubkey = pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU");
pub(crate) const USDC_DECIMALS: u8 = 6;
