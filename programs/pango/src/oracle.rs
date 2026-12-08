use anchor_lang::prelude::*;
use pyth_solana_receiver_sdk::price_update::{PriceUpdateV2, VerificationLevel};

const SOL_USD_FEED_ID: [u8; 32] = [
    0xef, 0x0d, 0x8b, 0x6f, 0xda, 0x2c, 0xeb, 0xa4, 0x1d, 0xa1, 0x5d, 0x40, 0x95, 0xd1, 0xda, 0x39,
    0x2a, 0x0d, 0x2f, 0x8e, 0xd0, 0xc6, 0xc7, 0xbc, 0x0f, 0x4c, 0xfa, 0xc8, 0xc2, 0x80, 0xb5, 0x6d,
];
const MAX_PRICE_AGE_SECONDS: i64 = 15;
const MAX_FUTURE_SKEW_SECONDS: i64 = 2;
const MAX_CONFIDENCE_BPS: u128 = 100;
const BASIS_POINTS: u128 = 10_000;
const USD_DECIMALS: i32 = 6;

pub(crate) fn read_sol_price(update: &PriceUpdateV2, now: i64) -> Result<u64> {
    let msg = &update.price_message;
    require!(msg.feed_id == SOL_USD_FEED_ID, OracleError::WrongFeed);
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
    #[msg("Price update is not for SOL/USD")]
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
    use pyth_solana_receiver_sdk::price_update::PriceFeedMessage;

    const NOW: i64 = 1_000;

    fn update() -> PriceUpdateV2 {
        PriceUpdateV2 {
            write_authority: Pubkey::default(),
            verification_level: VerificationLevel::Full,
            price_message: PriceFeedMessage {
                feed_id: SOL_USD_FEED_ID,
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

    fn assert_error(update: &PriceUpdateV2, expected: OracleError) {
        let error = read_sol_price(update, NOW).unwrap_err();
        let anchor_lang::error::Error::AnchorError(e) = error else {
            panic!("unexpected error: {error}");
        };
        assert_eq!(e.error_code_number, u32::from(expected));
    }

    #[test]
    fn reads_six_decimal_usd() {
        // 5_975_123_456 at exponent -8 is $59.75123456, truncated to micro-dollars.
        assert_eq!(read_sol_price(&update(), NOW).unwrap(), 59_751_234);
    }

    #[test]
    fn rejects_other_feeds() {
        let mut u = update();
        u.price_message.feed_id = [1; 32];
        assert_error(&u, OracleError::WrongFeed);
    }

    #[test]
    fn rejects_partial_verification() {
        let mut u = update();
        u.verification_level = VerificationLevel::Partial {
            num_signatures: 255,
        };
        assert_error(&u, OracleError::UnverifiedPrice);
    }

    #[test]
    fn rejects_stale_price() {
        let mut u = update();
        u.price_message.publish_time = NOW - 16;
        assert_error(&u, OracleError::StalePrice);
        u.price_message.publish_time = NOW - 15;
        assert!(read_sol_price(&u, NOW).is_ok());
        u.price_message.publish_time = 0;
        assert_error(&u, OracleError::StalePrice);
    }

    #[test]
    fn rejects_future_price() {
        let mut u = update();
        u.price_message.publish_time = NOW + 3;
        assert_error(&u, OracleError::FuturePrice);
        u.price_message.publish_time = NOW + 2;
        assert!(read_sol_price(&u, NOW).is_ok());
    }

    #[test]
    fn rejects_non_positive_price() {
        let mut u = update();
        u.price_message.price = 0;
        assert_error(&u, OracleError::NonPositivePrice);
        u.price_message.price = -1;
        assert_error(&u, OracleError::NonPositivePrice);
    }

    #[test]
    fn rejects_wide_confidence() {
        let mut u = update();
        u.price_message.price = 6_000_000_000;
        u.price_message.conf = 60_000_000; // exactly 1%
        assert!(read_sol_price(&u, NOW).is_ok());
        u.price_message.conf = 60_000_001;
        assert_error(&u, OracleError::WideConfidence);
    }

    #[test]
    fn rejects_unrepresentable_scale() {
        let mut u = update();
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
