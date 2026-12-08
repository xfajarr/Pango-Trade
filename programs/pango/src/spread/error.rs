#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SpreadError {
    InvalidTerms,
    InvalidSettlementPrice,
    Overflow,
    InvalidLeverage,
    InvalidDuration,
    InvalidCollateral,
    InvalidVolatility,
    InvalidPremium,
}
