use anchor_lang::prelude::*;

/// Markets allowed by Pango. Append variants to keep existing instruction discriminants stable.
#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum OracleMarket {
    SolUsd,
    BtcUsd,
}
