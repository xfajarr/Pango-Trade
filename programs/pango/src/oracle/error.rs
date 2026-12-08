use anchor_lang::prelude::*;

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
