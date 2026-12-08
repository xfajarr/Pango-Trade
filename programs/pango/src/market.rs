use anchor_lang::prelude::*;

/// Markets allowed by Pango. Append variants to keep existing instruction discriminants stable.
#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Debug, PartialEq, Eq)]
pub enum OracleMarket {
    SolUsd,
    BtcUsd,
    EthUsd,
}

pub const MARKET_COUNT: usize = 3;

impl OracleMarket {
    pub fn index(self) -> usize {
        self as usize
    }
}
