use anchor_lang::prelude::*;

/// Markets allowed by Pango. Append variants to keep existing instruction discriminants stable.
#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Clone, Copy, Debug, PartialEq, Eq)]
pub enum OracleMarket {
    SolUsd,
    BtcUsd,
    EthUsd,
    SolSim,
}

pub const MARKET_COUNT: usize = 3;

impl OracleMarket {
    pub fn vol_index(self) -> usize {
        match self {
            OracleMarket::SolSim => OracleMarket::SolUsd as usize,
            m => m as usize,
        }
    }
}
