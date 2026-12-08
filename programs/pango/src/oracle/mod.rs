use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::{PriceFeedMessage, PriceUpdateV2, VerificationLevel};

mod config;
#[cfg(test)]
mod tests;

use crate::error::PangoError as OracleError;
use crate::market::OracleMarket;
use config::{
    pyth_feed_id, BASIS_POINTS, MAX_CONFIDENCE_BPS, MAX_EXPIRY_UPDATE_DELAY_SECONDS,
    MAX_FUTURE_SKEW_SECONDS, MAX_PRICE_AGE_SECONDS, USD_DECIMALS,
};

fn verified_message(update: &PriceUpdateV2, market: OracleMarket) -> Result<&PriceFeedMessage> {
    let msg = &update.price_message;
    require!(msg.feed_id == pyth_feed_id(market), OracleError::WrongFeed);
    require!(
        update.verification_level == VerificationLevel::Full,
        OracleError::UnverifiedPrice
    );
    Ok(msg)
}

pub(crate) fn read_price(update: &PriceUpdateV2, market: OracleMarket, now: i64) -> Result<u64> {
    let msg = verified_message(update, market)?;
    require!(
        msg.publish_time > 0 && msg.publish_time >= now.saturating_sub(MAX_PRICE_AGE_SECONDS),
        OracleError::StalePrice
    );
    require!(
        msg.publish_time <= now.saturating_add(MAX_FUTURE_SKEW_SECONDS),
        OracleError::FuturePrice
    );
    normalize_price(msg)
}

pub(crate) fn read_expiry_price(
    update: &PriceUpdateV2,
    market: OracleMarket,
    expiry: i64,
    now: i64,
) -> Result<u64> {
    require!(expiry > 0, OracleError::InvalidExpiry);
    require!(now >= expiry, OracleError::NotExpired);
    let msg = verified_message(update, market)?;
    require!(msg.publish_time <= now, OracleError::FuturePrice);
    // Bracket the expiry so the settler cannot choose a later price.
    require!(
        msg.prev_publish_time < expiry
            && expiry <= msg.publish_time
            && msg.publish_time <= expiry.saturating_add(MAX_EXPIRY_UPDATE_DELAY_SECONDS),
        OracleError::ExpiryNotCovered
    );
    normalize_price(msg)
}

fn normalize_price(msg: &PriceFeedMessage) -> Result<u64> {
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
