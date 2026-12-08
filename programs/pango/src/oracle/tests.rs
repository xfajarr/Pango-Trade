use super::*;
use pyth_solana_receiver_sdk::price_update::{get_feed_id_from_hex, PriceFeedMessage};

const NOW: i64 = 1_000;
const SOL_FEED: &str = "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d";
const BTC_FEED: &str = "e62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43";
const ETH_FEED: &str = "ff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace";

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

fn assert_oracle_error(error: anchor_lang::error::Error, expected: OracleError) {
    let anchor_lang::error::Error::AnchorError(e) = error else {
        panic!("unexpected error: {error}");
    };
    assert_eq!(e.error_code_number, u32::from(expected));
}

fn assert_market_error(update: &PriceUpdateV2, market: OracleMarket, expected: OracleError) {
    assert_oracle_error(read_price(update, market, NOW).unwrap_err(), expected);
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
    let eth = update(get_feed_id_from_hex(ETH_FEED).unwrap());
    assert!(read_price(&eth, OracleMarket::EthUsd, NOW).is_ok());
    assert_market_error(&eth, OracleMarket::SolUsd, OracleError::WrongFeed);
    assert_market_error(&sol, OracleMarket::EthUsd, OracleError::WrongFeed);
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
    u.price_message.publish_time = NOW - 61;
    assert_error(&u, OracleError::StalePrice);
    u.price_message.publish_time = NOW - 60;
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

fn assert_expiry_error(update: &PriceUpdateV2, expiry: i64, now: i64, expected: OracleError) {
    assert_oracle_error(
        read_expiry_price(update, OracleMarket::SolUsd, expiry, now).unwrap_err(),
        expected,
    );
}

#[test]
fn reads_the_update_covering_expiry() {
    // The update published at NOW covers expiry NOW; the keeper may be delayed.
    assert_eq!(
        read_expiry_price(&sol_update(), OracleMarket::SolUsd, NOW, NOW + 3600).unwrap(),
        59_751_234
    );
}

#[test]
fn rejects_a_non_positive_expiry() {
    assert_expiry_error(&sol_update(), 0, NOW, OracleError::InvalidExpiry);
}

#[test]
fn rejects_an_unexpired_position() {
    assert_expiry_error(&sol_update(), NOW, NOW - 1, OracleError::NotExpired);
}

#[test]
fn requires_the_update_to_bracket_expiry() {
    // prev_publish_time == expiry does not bracket it.
    assert_expiry_error(&sol_update(), NOW - 1, NOW, OracleError::ExpiryNotCovered);
    // An update published before expiry cannot cover it.
    let mut u = sol_update();
    u.price_message.publish_time = NOW - 1;
    u.price_message.prev_publish_time = NOW - 2;
    assert_expiry_error(&u, NOW, NOW, OracleError::ExpiryNotCovered);
}

#[test]
fn caps_how_late_the_covering_update_may_publish() {
    let mut u = sol_update();
    u.price_message.publish_time = NOW + 60;
    u.price_message.prev_publish_time = NOW - 1;
    assert!(read_expiry_price(&u, OracleMarket::SolUsd, NOW, NOW + 61).is_ok());
    u.price_message.publish_time = NOW + 61;
    assert_expiry_error(&u, NOW, NOW + 61, OracleError::ExpiryNotCovered);
}

#[test]
fn rejects_an_update_published_after_the_read() {
    let mut u = sol_update();
    u.price_message.prev_publish_time = NOW - 2;
    assert_expiry_error(&u, NOW - 1, NOW - 1, OracleError::FuturePrice);
}

#[test]
fn expiry_price_enforces_confidence() {
    let mut u = sol_update();
    u.price_message.conf = u64::MAX;
    assert_expiry_error(&u, NOW, NOW, OracleError::WideConfidence);
}
