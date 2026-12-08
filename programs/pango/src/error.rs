use anchor_lang::prelude::*;

#[error_code]
pub enum PangoError {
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
    #[msg("Expiry timestamp must be positive")]
    InvalidExpiry,
    #[msg("Position has not reached its expiry")]
    NotExpired,
    #[msg("Price update does not cover the position's expiry")]
    ExpiryNotCovered,

    // Vault errors start at 6100.
    #[msg("Vault initialization requires the program upgrade authority")]
    InvalidUpgradeAuthority = 100,
    #[msg("Vault requires an allowed six-decimal dollar mint")]
    InvalidMint,
    #[msg("Amount must be greater than zero")]
    InvalidAmount,
    #[msg("Withdrawal would spend reserved collateral")]
    InsufficientAvailableBalance,

    // Position errors start at 6200.
    #[msg("Opening positions is paused")]
    TradingPaused = 200,
    #[msg("Volatility has not been set or has expired")]
    StaleVolatility,
    #[msg("Volatility is outside the supported range")]
    InvalidVolatility,
    #[msg("Position terms are outside the supported range")]
    InvalidPositionTerms,
    #[msg("Price or quantity exceeded the trader's limit")]
    SlippageExceeded,
    #[msg("Position would exceed vault utilization limits")]
    UtilizationExceeded,
    #[msg("Position has already settled")]
    AlreadySettled,
    #[msg("Position accounting overflow or reserve mismatch")]
    PositionAccounting,
    #[msg("Only the position owner can close early")]
    NotPositionOwner,
    #[msg("Position is within the early-close cutoff or has expired")]
    CloseCutoff,

    // Fade errors start at 6300.
    #[msg("Fade share is zero or exceeds the shares left on this position")]
    InvalidFadeShare = 300,
    #[msg("A trader cannot fade their own position")]
    SelfFade,
    #[msg("Fade stake is zero or exceeds the fader's limit")]
    InvalidFadeStake,
    #[msg("The underlying position has not finalized")]
    FadePositionActive,
    #[msg("Fade has already been claimed")]
    FadeAlreadyClaimed,

    #[msg("Only the sim oracle authority can publish sim prices")]
    NotSimAuthority = 400,
    #[msg("Sim prices must be new, past, positive and at most 64 per call")]
    InvalidSimPrices,
}
