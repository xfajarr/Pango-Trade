use anchor_lang::{prelude::Pubkey, pubkey};

pub(crate) const VAULT_SEED: &[u8] = b"vault";
pub(crate) const VAULT_TOKEN_SEED: &[u8] = b"vault_token";
/// One vault per mint: Circle Devnet USDC, and Pango's own devnet dollar for the faucet.
pub(super) const ALLOWED_MINTS: [Pubkey; 2] = [
    pubkey!("4zMMC9srt5Ri5X14GAgXhaHii3GnPAEERYPJgZJDncDU"),
    pubkey!("FAwCjbkUKabtZeoEKo1LvUso7sU9ceehz4bd6TAhbvTE"),
];
pub(crate) const USDC_DECIMALS: u8 = 6;
