use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::{PriceFeedMessage, PriceUpdateV2, VerificationLevel};

mod config;
#[cfg(test)]
mod tests;

use crate::error::PangoError as OracleError;
use crate::market::OracleMarket;
use crate::sim;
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

pub(crate) fn spot(account: &AccountInfo, market: OracleMarket, now: i64) -> Result<(u64, i64)> {
    if market == OracleMarket::SolSim {
        let (price, time) = sim::latest(account)?;
        require!(
            time > 0 && time >= now.saturating_sub(MAX_PRICE_AGE_SECONDS),
            OracleError::StalePrice
        );
        require!(
            time <= now.saturating_add(MAX_FUTURE_SKEW_SECONDS),
            OracleError::FuturePrice
        );
        return Ok((price, time));
    }
    let update = pyth_update(account)?;
    Ok((read_price(&update, market, now)?, update.price_message.publish_time))
}

pub(crate) fn expiry_price(
    account: &AccountInfo,
    market: OracleMarket,
    expiry: i64,
    now: i64,
) -> Result<(u64, i64)> {
    if market == OracleMarket::SolSim {
        require!(now >= expiry, OracleError::NotExpired);
        let price = sim::at(account, expiry)?.ok_or(OracleError::ExpiryNotCovered)?;
        return Ok((price, expiry));
    }
    let update = pyth_update(account)?;
    Ok((
        read_expiry_price(&update, market, expiry, now)?,
        update.price_message.publish_time,
    ))
}

fn pyth_update(account: &AccountInfo) -> Result<PriceUpdateV2> {
    require_keys_eq!(
        *account.owner,
        PriceUpdateV2::owner(),
        ErrorCode::AccountOwnedByWrongProgram
    );
    PriceUpdateV2::try_deserialize(&mut &account.try_borrow_data()?[..])
}
