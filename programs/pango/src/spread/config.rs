pub(super) const QUANTITY_SCALE: u128 = 1_000_000_000;
pub(super) const WAD: i128 = 1_000_000_000_000_000_000;
pub(super) const YEAR_SECONDS: i128 = 31_536_000;
pub(super) const BPS: u128 = 10_000;
pub(super) const OPEN_FEE_BPS: u128 = 40;
pub(super) const CLOSE_SPREAD_BPS: u128 = 100;
pub(super) const MIN_COLLATERAL: u64 = 10_000_000;
pub(super) const MAX_COLLATERAL: u64 = 1_000_000_000;
pub(super) const MIN_VOL_BPS: u32 = 1_000;
pub(super) const MAX_VOL_BPS: u32 = 30_000;
pub(super) const MIN_LEVERAGE: u8 = 2;
pub(super) const CAP_MULTIPLE: u128 = 3;
pub(super) const SHORT_CAP_DIVISOR: u128 = 10;
pub(super) const MAX_PAYOUT_MULTIPLE: u128 = 6;
pub(super) const MIN_NORMALIZED_PREMIUM: i128 = 1_000_000_000;
// (duration seconds, maximum leverage, volatility markup bps)
pub(super) const DURATIONS: [(i64, u8, u32); 5] = [
    (900, 50, 13_000),
    (3_600, 25, 12_000),
    (14_400, 20, 11_500),
    (86_400, 10, 11_000),
    (120, 50, 13_000),
];
