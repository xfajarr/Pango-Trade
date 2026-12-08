mod config;
mod error;
#[cfg(test)]
mod tests;

pub mod quote;

use anchor_lang::prelude::{borsh, AnchorDeserialize, AnchorSerialize, InitSpace};
use config::QUANTITY_SCALE;
pub use error::SpreadError;

#[derive(AnchorSerialize, AnchorDeserialize, InitSpace, Debug, Clone, Copy, PartialEq, Eq)]
pub enum SpreadSide {
    Long,
    Short,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Spread {
    side: SpreadSide,
    floor: u64,
    cap: u64,
    quantity_nanos: u64,
    reserve_micro_usdc: u64,
}

impl Spread {
    /// Floor and cap are in micro-USD per unit of the underlying.
    pub fn new(
        side: SpreadSide,
        floor: u64,
        cap: u64,
        quantity_nanos: u64,
    ) -> Result<Self, SpreadError> {
        let (lower, upper) = match side {
            SpreadSide::Long => (floor, cap),
            SpreadSide::Short => (cap, floor),
        };
        if lower == 0 || upper <= lower || quantity_nanos == 0 {
            return Err(SpreadError::InvalidTerms);
        }
        let width = upper - lower;
        let reserve = obligation(width, quantity_nanos).div_ceil(QUANTITY_SCALE);
        let reserve_micro_usdc = u64::try_from(reserve).map_err(|_| SpreadError::Overflow)?;
        Ok(Self {
            side,
            floor,
            cap,
            quantity_nanos,
            reserve_micro_usdc,
        })
    }

    /// Maximum amount to reserve, rounded up to the next micro-USDC.
    pub fn reserve_micro_usdc(&self) -> u64 {
        self.reserve_micro_usdc
    }

    /// Trader payout rounded down. `price` is the verified expiry price in micro-USD.
    pub fn payout_micro_usdc(&self, price: u64) -> Result<u64, SpreadError> {
        if price == 0 {
            return Err(SpreadError::InvalidSettlementPrice);
        }
        let movement = match self.side {
            SpreadSide::Long => price.clamp(self.floor, self.cap) - self.floor,
            SpreadSide::Short => self.floor - price.clamp(self.cap, self.floor),
        };
        let payout = obligation(movement, self.quantity_nanos) / QUANTITY_SCALE;
        u64::try_from(payout).map_err(|_| SpreadError::Overflow)
    }
}

fn obligation(delta: u64, quantity_nanos: u64) -> u128 {
    // The widened product of two u64 values always fits in u128.
    u128::from(delta) * u128::from(quantity_nanos)
}
