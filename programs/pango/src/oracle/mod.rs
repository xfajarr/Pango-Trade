use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::{PriceUpdateV2, VerificationLevel};

mod error;
#[cfg(test)]
mod tests;

use crate::market::OracleMarket;
use error::OracleError;

const MAX_PRICE_AGE_SECONDS: i64 = 15;
const MAX_FUTURE_SKEW_SECONDS: i64 = 2;
const MAX_CONFIDENCE_BPS: u128 = 100;
const BASIS_POINTS: u128 = 10_000;
const USD_DECIMALS: i32 = 6;

pub(crate) fn read_price(update: &PriceUpdateV2, market: OracleMarket, now: i64) -> Result<u64> {
    let msg = &update.price_message;
    require!(msg.feed_id == market.pyth_feed_id(), OracleError::WrongFeed);
    require!(
        update.verification_level == VerificationLevel::Full,
        OracleError::UnverifiedPrice
    );
    require!(
        msg.publish_time > 0 && msg.publish_time >= now.saturating_sub(MAX_PRICE_AGE_SECONDS),
        OracleError::StalePrice
    );
    require!(
        msg.publish_time <= now.saturating_add(MAX_FUTURE_SKEW_SECONDS),
        OracleError::FuturePrice
    );
    require!(msg.price > 0, OracleError::NonPositivePrice);
    // Both inputs share the same exponent, so confidence is checked before rounding.
    let price = msg.price as u128;
    require!(
        u128::from(msg.conf) * BASIS_POINTS <= price * MAX_CONFIDENCE_BPS,
        OracleError::WideConfidence
    );
    let shift = msg
        .exponent
        .checked_add(USD_DECIMALS)
        .ok_or(OracleError::InvalidScale)?;
    let factor = 10u128
        .checked_pow(shift.unsigned_abs())
        .ok_or(OracleError::InvalidScale)?;
    let scaled = if shift < 0 {
        price / factor
    } else {
        price.checked_mul(factor).ok_or(OracleError::InvalidScale)?
    };
    require!(scaled > 0, OracleError::NonPositivePrice);
    u64::try_from(scaled).map_err(|_| error!(OracleError::InvalidScale))
}
