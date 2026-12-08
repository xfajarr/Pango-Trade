use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::{PriceUpdateV2, VerificationLevel};

use crate::market::OracleMarket;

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

#[error_code]
pub enum OracleError {
    #[msg("Price update does not match the requested market")]
    WrongFeed,
    #[msg("Price update is not fully verified")]
    UnverifiedPrice,
    #[msg("Price update is too old")]
    StalePrice,
    #[msg("Price update is too far in the future")]
    FuturePrice,
    #[msg("USD price must be positive")]
    NonPositivePrice,
    #[msg("Price confidence interval is too wide")]
    WideConfidence,
    #[msg("Price cannot be represented in 6-decimal USD units")]
    InvalidScale,
}

#[cfg(test)]
mod tests {
    use super::*;
    use pyth_solana_receiver_sdk::price_update::{get_feed_id_from_hex, PriceFeedMessage};

    const NOW: i64 = 1_000;
    const SOL_FEED: &str = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
    const BTC_FEED: &str = "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";

    fn update(feed_id: [u8; 32]) -> PriceUpdateV2 {
        PriceUpdateV2 {
            write_authority: Pubkey::default(),
            verification_level: VerificationLevel::Full,
            price_message: PriceFeedMessage {
                feed_id,
                price: 5_975_123_456,
                conf: 10_000,
                exponent: -8,
                publish_time: NOW,
                prev_publish_time: NOW - 1,
                ema_price: 5_975_123_456,
                ema_conf: 10_000,
            },
            posted_slot: 1,
        }
    }

    fn sol_update() -> PriceUpdateV2 {
        update(get_feed_id_from_hex(SOL_FEED).unwrap())
    }

    fn assert_market_error(update: &PriceUpdateV2, market: OracleMarket, expected: OracleError) {
        let error = read_price(update, market, NOW).unwrap_err();
        let anchor_lang::error::Error::AnchorError(e) = error else {
            panic!("unexpected error: {error}");
        };
        assert_eq!(e.error_code_number, u32::from(expected));
    }

    fn assert_error(update: &PriceUpdateV2, expected: OracleError) {
        assert_market_error(update, OracleMarket::SolUsd, expected);
    }

    #[test]
    fn reads_six_decimal_usd() {
        // 5_975_123_456 at exponent -8 is $59.75123456, truncated to micro-dollars.
        assert_eq!(
            read_price(&sol_update(), OracleMarket::SolUsd, NOW).unwrap(),
            59_751_234
        );
    }

    #[test]
    fn verifies_the_requested_market_feed() {
        let sol = sol_update();
        let mut btc = update(get_feed_id_from_hex(BTC_FEED).unwrap());
        btc.price_message.price = 4_765_123_456_789;
        assert_eq!(
            read_price(&btc, OracleMarket::BtcUsd, NOW).unwrap(),
            47_651_234_567
        );
        assert_market_error(&btc, OracleMarket::SolUsd, OracleError::WrongFeed);
        assert_market_error(&sol, OracleMarket::BtcUsd, OracleError::WrongFeed);
    }

    #[test]
    fn rejects_other_feeds() {
        let mut u = sol_update();
        u.price_message.feed_id = [1; 32];
        assert_error(&u, OracleError::WrongFeed);
    }

    #[test]
    fn rejects_partial_verification() {
        let mut u = sol_update();
        u.verification_level = VerificationLevel::Partial {
            num_signatures: 255,
        };
        assert_error(&u, OracleError::UnverifiedPrice);
    }

    #[test]
    fn rejects_stale_price() {
        let mut u = sol_update();
        u.price_message.publish_time = NOW - 16;
        assert_error(&u, OracleError::StalePrice);
        u.price_message.publish_time = NOW - 15;
        assert!(read_price(&u, OracleMarket::SolUsd, NOW).is_ok());
        u.price_message.publish_time = 0;
        assert_error(&u, OracleError::StalePrice);
    }

    #[test]
    fn rejects_future_price() {
        let mut u = sol_update();
        u.price_message.publish_time = NOW + 3;
        assert_error(&u, OracleError::FuturePrice);
        u.price_message.publish_time = NOW + 2;
        assert!(read_price(&u, OracleMarket::SolUsd, NOW).is_ok());
    }

    #[test]
    fn rejects_non_positive_price() {
        let mut u = sol_update();
        u.price_message.price = 0;
        assert_error(&u, OracleError::NonPositivePrice);
        u.price_message.price = -1;
        assert_error(&u, OracleError::NonPositivePrice);
    }

    #[test]
    fn rejects_wide_confidence() {
        let mut u = sol_update();
        u.price_message.price = 6_000_000_000;
        u.price_message.conf = 60_000_000; // exactly 1%
        assert!(read_price(&u, OracleMarket::SolUsd, NOW).is_ok());
        u.price_message.conf = 60_000_001;
        assert_error(&u, OracleError::WideConfidence);
    }

    #[test]
    fn rejects_unrepresentable_scale() {
        let mut u = sol_update();
        u.price_message.exponent = i32::MAX;
        assert_error(&u, OracleError::InvalidScale);
        // -30 underflows to zero micro-dollars.
        u.price_message.exponent = -30;
        assert_error(&u, OracleError::NonPositivePrice);
        // Huge positive price overflows u64 after scaling.
        u.price_message.exponent = 10;
        u.price_message.price = i64::MAX;
        u.price_message.conf = 0;
        assert_error(&u, OracleError::InvalidScale);
    }
}
