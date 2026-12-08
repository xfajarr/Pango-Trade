use super::{buyback_value, duration_seconds, entry_quote, mark_value};
use crate::spread::{Spread, SpreadError, SpreadSide};

// Reference vectors from app/src/lib/pricing.ts with protocol integer floor/cap and ceiling fee.
#[test]
fn matches_reference_entry_quotes() {
    let cases: [(SpreadSide, u64, u8, u8, u64, u32, u64, u64, u64, u64, u64); 8] = [
        (
            SpreadSide::Long,
            59_751_234,
            5,
            0,
            10_000_000,
            1_000,
            47_800_987,
            95_601_974,
            40_000,
            833_455_576,
            39_840_000,
        ),
        (
            SpreadSide::Short,
            59_751_234,
            2,
            0,
            25_000_000,
            15_000,
            89_626_851,
            5_975_123,
            100_000,
            833_455_590,
            69_720_001,
        ),
        (
            SpreadSide::Long,
            59_751_234,
            50,
            0,
            250_000_000,
            30_000,
            58_556_209,
            63_336_308,
            1_000_000,
            191_130_018_684,
            913_620_412,
        ),
        (
            SpreadSide::Short,
            59_751_234,
            25,
            1,
            123_456_789,
            7_000,
            62_141_283,
            52_581_085,
            493_828,
            51_447_867_613,
            491_851_802,
        ),
        (
            SpreadSide::Long,
            47_065_071_215,
            20,
            2,
            500_000_000,
            30_000,
            44_711_817_654,
            54_124_831_897,
            2_000_000,
            177_972_874,
            1_675_261_198,
        ),
        (
            SpreadSide::Short,
            47_065_071_215,
            10,
            3,
            1_000_000_000,
            1_000,
            51_771_578_336,
            32_945_549_850,
            4_000_000,
            211_621_904,
            3_983_999_993,
        ),
        (
            SpreadSide::Short,
            59_751_234,
            3,
            0,
            12_345_678,
            30_000,
            79_668_312,
            5_975_123,
            49_383,
            617_374_446,
            45_496_292,
        ),
        (
            SpreadSide::Long,
            100_000_000,
            2,
            3,
            10_000_001,
            14_500,
            50_000_000,
            250_000_000,
            40_001,
            199_199_999,
            39_840_000,
        ),
    ];
    for (side, entry, leverage, idx, collateral, vol, floor, cap, fee, qty, reserve) in cases {
        let quote = entry_quote(side, entry, leverage, idx, collateral, vol)
            .unwrap_or_else(|e| panic!("{side:?} {entry} x{leverage} t{idx}: {e:?}"));
        assert_eq!(quote.floor, floor, "floor {side:?} {entry}");
        assert_eq!(quote.cap, cap, "cap {side:?} {entry}");
        assert_eq!(quote.fee, fee, "fee {side:?} {entry}");
        for (actual, expected, label) in [
            (quote.quantity_nanos, qty, "quantity"),
            (quote.reserve_micro_usdc, reserve, "reserve"),
        ] {
            assert!(
                actual.abs_diff(expected) <= 1.max(expected / 1_000_000),
                "{label} {side:?} {entry}: {actual} vs {expected}"
            );
        }
    }
}

#[test]
fn rejects_out_of_range_inputs() {
    assert_eq!(
        entry_quote(SpreadSide::Long, 59_751_234, 5, 5, 10_000_000, 7_000).unwrap_err(),
        SpreadError::InvalidDuration
    );
    assert_eq!(
        entry_quote(SpreadSide::Long, 59_751_234, 26, 1, 10_000_000, 7_000).unwrap_err(),
        SpreadError::InvalidLeverage
    );
    assert_eq!(
        entry_quote(SpreadSide::Long, 59_751_234, 5, 1, 9_999_999, 7_000).unwrap_err(),
        SpreadError::InvalidCollateral
    );
    assert_eq!(
        entry_quote(SpreadSide::Long, 59_751_234, 5, 1, 10_000_000, 0).unwrap_err(),
        SpreadError::InvalidVolatility
    );
    assert_eq!(
        entry_quote(SpreadSide::Long, 0, 5, 1, 10_000_000, 7_000).unwrap_err(),
        SpreadError::InvalidTerms
    );
    assert_eq!(duration_seconds(0).unwrap(), 900);
}

#[test]
fn mark_and_buyback_match_reference() {
    let spread = Spread::new(SpreadSide::Long, 47_405_311, 94_810_622, 840_412_146).unwrap();
    let mark = mark_value(&spread, 65_000_000, 0, 899, 1_000).unwrap();
    assert_eq!(mark, 14_786_790);
    assert_eq!(buyback_value(mark), 14_638_922);
    // Tail strikes saturate instead of overflowing.
    assert_eq!(mark_value(&spread, 1, 0, 899, 1_000).unwrap(), 0);
    let deep = mark_value(&spread, u64::MAX, 0, 899, 1_000).unwrap();
    assert!(deep <= spread.reserve_micro_usdc());
}

#[test]
fn short_mark_mirrors_across_spot_extremes() {
    let spread = Spread::new(SpreadSide::Short, 120_000_000, 40_000_000, 1_250_000_000).unwrap();
    assert_eq!(mark_value(&spread, 1, 0, 899, 1_000).unwrap(), 100_000_000);
    assert_eq!(mark_value(&spread, u64::MAX, 0, 899, 1_000).unwrap(), 0);
    for left in [0, 901] {
        assert_eq!(
            mark_value(&spread, 65_000_000, 0, left, 1_000).unwrap_err(),
            SpreadError::InvalidDuration
        );
    }
}
