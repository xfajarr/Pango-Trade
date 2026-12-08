use super::{Spread, SpreadError, SpreadSide};

#[test]
fn long_spread_payout_tracks_the_clamped_price() {
    let spread = Spread::new(SpreadSide::Long, 80_000_000, 160_000_000, 1_250_000_000).unwrap();
    assert_eq!(spread.reserve_micro_usdc(), 100_000_000);
    let prices = [
        70_000_000,
        80_000_000,
        100_000_000,
        160_000_000,
        180_000_000,
    ];
    let expected = [0, 0, 25_000_000, 100_000_000, 100_000_000];
    for (price, payout) in prices.into_iter().zip(expected) {
        assert_eq!(spread.payout_micro_usdc(price).unwrap(), payout);
    }
}

#[test]
fn short_spread_payout_mirrors_the_long() {
    let spread = Spread::new(SpreadSide::Short, 120_000_000, 40_000_000, 1_250_000_000).unwrap();
    assert_eq!(spread.reserve_micro_usdc(), 100_000_000);
    let prices = [
        130_000_000,
        120_000_000,
        100_000_000,
        40_000_000,
        20_000_000,
    ];
    let expected = [0, 0, 25_000_000, 100_000_000, 100_000_000];
    for (price, payout) in prices.into_iter().zip(expected) {
        assert_eq!(spread.payout_micro_usdc(price).unwrap(), payout);
    }
}

#[test]
fn reserve_rounds_up_and_payout_rounds_down() {
    // Half a unit at a 3-micro width: obligation is 1.5 micro-USDC.
    for (side, floor, cap) in [(SpreadSide::Long, 100, 103), (SpreadSide::Short, 103, 100)] {
        let spread = Spread::new(side, floor, cap, 500_000_000).unwrap();
        assert_eq!(spread.reserve_micro_usdc(), 2);
        // For a long the max payout is at the cap; for a short `cap` is the lower strike.
        assert_eq!(spread.payout_micro_usdc(cap).unwrap(), 1);
    }
}

#[test]
fn rejects_invalid_terms() {
    for (side, floor, cap) in [
        (SpreadSide::Long, 20, 19),
        (SpreadSide::Short, 19, 20),
        (SpreadSide::Long, 20, 20),
        (SpreadSide::Short, 20, 0),
    ] {
        assert_eq!(
            Spread::new(side, floor, cap, 1).unwrap_err(),
            SpreadError::InvalidTerms
        );
    }
    assert_eq!(
        Spread::new(SpreadSide::Long, 19, 20, 0).unwrap_err(),
        SpreadError::InvalidTerms
    );
}

#[test]
fn rejects_a_zero_settlement_price() {
    let spread = Spread::new(SpreadSide::Long, 20, 30, 1).unwrap();
    assert_eq!(
        spread.payout_micro_usdc(0).unwrap_err(),
        SpreadError::InvalidSettlementPrice
    );
}

#[test]
fn widens_the_product_before_scaling() {
    let spread = Spread::new(SpreadSide::Long, 1, u64::MAX, 1_000_000_000).unwrap();
    assert_eq!(spread.reserve_micro_usdc(), u64::MAX - 1);
    assert_eq!(spread.payout_micro_usdc(u64::MAX).unwrap(), u64::MAX - 1);
    assert_eq!(
        Spread::new(SpreadSide::Long, 1, u64::MAX, u64::MAX).unwrap_err(),
        SpreadError::Overflow
    );
}
