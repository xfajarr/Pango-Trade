use super::config::*;
use super::{Spread, SpreadError, SpreadSide};

mod fixed;
#[cfg(test)]
mod tests;

#[derive(Debug, PartialEq, Eq)]
pub struct EntryQuote {
    pub floor: u64,
    pub cap: u64,
    pub quantity_nanos: u64,
    pub fee: u64,
    pub reserve_micro_usdc: u64,
}

pub fn valid_volatility(vol_bps: u32) -> bool {
    (MIN_VOL_BPS..=MAX_VOL_BPS).contains(&vol_bps)
}

pub fn duration_seconds(index: u8) -> Result<i64, SpreadError> {
    Ok(duration(index)?.0)
}

fn duration(index: u8) -> Result<(i64, u8, u32), SpreadError> {
    DURATIONS
        .get(usize::from(index))
        .copied()
        .ok_or(SpreadError::InvalidDuration)
}

pub fn entry_quote(
    side: SpreadSide,
    entry: u64,
    leverage: u8,
    duration_index: u8,
    collateral: u64,
    vol_bps: u32,
) -> Result<EntryQuote, SpreadError> {
    let (secs, max_leverage, markup) = duration(duration_index)?;
    if !(MIN_LEVERAGE..=max_leverage).contains(&leverage) {
        return Err(SpreadError::InvalidLeverage);
    }
    if !(MIN_COLLATERAL..=MAX_COLLATERAL).contains(&collateral) {
        return Err(SpreadError::InvalidCollateral);
    }
    if !valid_volatility(vol_bps) {
        return Err(SpreadError::InvalidVolatility);
    }
    if entry == 0 {
        return Err(SpreadError::InvalidTerms);
    }
    let (floor, cap) = levels(side, entry, leverage)?;
    let unit_n = unit_normalized(side, entry, floor, cap, secs, vol_bps, markup)?;
    if unit_n <= MIN_NORMALIZED_PREMIUM {
        return Err(SpreadError::InvalidPremium);
    }
    let collateral = u128::from(collateral);
    let fee = (collateral * OPEN_FEE_BPS).div_ceil(BPS);
    let notional = (collateral - fee) * QUANTITY_SCALE * WAD as u128;
    let premium = u128::from(entry)
        .checked_mul(unit_n as u128)
        .ok_or(SpreadError::Overflow)?;
    let quantity_nanos = u64::try_from(notional / premium).map_err(|_| SpreadError::Overflow)?;
    let spread = Spread::new(side, floor, cap, quantity_nanos)?;
    let reserve_micro_usdc = spread.reserve_micro_usdc();
    if u128::from(reserve_micro_usdc) > collateral * MAX_PAYOUT_MULTIPLE {
        return Err(SpreadError::InvalidPremium);
    }
    Ok(EntryQuote {
        floor,
        cap,
        quantity_nanos,
        fee: fee as u64,
        reserve_micro_usdc,
    })
}

fn levels(side: SpreadSide, entry: u64, leverage: u8) -> Result<(u64, u64), SpreadError> {
    let s = u128::from(entry);
    let l = u128::from(leverage);
    let (floor, cap) = match side {
        SpreadSide::Long => (s * (l - 1) / l, s * (l + CAP_MULTIPLE) / l),
        SpreadSide::Short => (
            s * (l + 1) / l,
            (s * l.saturating_sub(CAP_MULTIPLE) / l).max(s / SHORT_CAP_DIVISOR),
        ),
    };
    let floor = u64::try_from(floor).map_err(|_| SpreadError::Overflow)?;
    let cap = u64::try_from(cap).map_err(|_| SpreadError::Overflow)?;
    if floor == 0 || cap == 0 || floor == cap {
        return Err(SpreadError::InvalidTerms);
    }
    Ok((floor, cap))
}

fn unit_normalized(
    side: SpreadSide,
    entry: u64,
    floor: u64,
    cap: u64,
    seconds: i64,
    vol_bps: u32,
    markup: u32,
) -> Result<i128, SpreadError> {
    let t = i128::from(seconds) * WAD / YEAR_SECONDS;
    let vol = i128::from(vol_bps) * i128::from(markup) * WAD / (BPS * BPS) as i128;
    let vol_root_t = fixed::mul(vol, (t * WAD).isqrt());
    let floor_k = i128::from(floor) * WAD / i128::from(entry);
    let cap_k = i128::from(cap) * WAD / i128::from(entry);
    let floor_call = fixed::call(floor_k, vol_root_t);
    let cap_call = fixed::call(cap_k, vol_root_t);
    Ok(match side {
        SpreadSide::Long => floor_call - cap_call,
        SpreadSide::Short => (floor_call - cap_call) + (floor_k - cap_k),
    })
}

pub(crate) fn mark_value(
    spread: &Spread,
    spot: u64,
    duration_index: u8,
    seconds_left: i64,
    vol_bps: u32,
) -> Result<u64, SpreadError> {
    let (duration_secs, _, markup) = duration(duration_index)?;
    if !valid_volatility(vol_bps) {
        return Err(SpreadError::InvalidVolatility);
    }
    if !(1..=duration_secs).contains(&seconds_left) {
        return Err(SpreadError::InvalidDuration);
    }
    if spot == 0 {
        return Err(SpreadError::InvalidSettlementPrice);
    }
    let unit_n = unit_normalized(
        spread.side,
        spot,
        spread.floor,
        spread.cap,
        seconds_left,
        vol_bps,
        markup,
    )?
    .max(0) as u128;
    // Split the normalized amount into whole and fractional price units before applying quantity.
    let wad = WAD as u128;
    let width = spread.floor.abs_diff(spread.cap);
    let scaled = u128::from(spot)
        .checked_mul(unit_n)
        .ok_or(SpreadError::Overflow)?
        .min(u128::from(width) * wad);
    let qty = u128::from(spread.quantity_nanos);
    let whole = (scaled / wad)
        .checked_mul(qty)
        .ok_or(SpreadError::Overflow)?;
    let fraction = ((scaled % wad) * qty) / wad;
    let value = whole.checked_add(fraction).ok_or(SpreadError::Overflow)? / QUANTITY_SCALE;
    u64::try_from(value).map_err(|_| SpreadError::Overflow)
}

pub(crate) fn buyback_value(mark: u64) -> u64 {
    (u128::from(mark) * (BPS - CLOSE_SPREAD_BPS) / BPS) as u64
}
