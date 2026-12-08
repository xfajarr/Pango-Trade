use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

mod config;
mod state;

use crate::error::PangoError;
use crate::position::config::CLOSE_CUTOFF_SECONDS;
use crate::position::{current_vol, position_spread, state::Position};
use crate::spread::quote::mark_value;
use crate::vault::config::{USDC_DECIMALS, VAULT_SEED, VAULT_TOKEN_SEED};
use crate::vault::{state::Vault, transfer_from_vault};
use crate::oracle;
use config::{FADE_SEED, FULL_SHARE_BPS};
use state::Fade;

#[derive(Accounts)]
#[instruction(nonce: u64)]
pub struct OpenFade<'info> {
    #[account(mut)]
    pub fader: Signer<'info>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(seeds = [VAULT_SEED, mint.key().as_ref()], bump, has_one = mint)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [VAULT_TOKEN_SEED, vault.key().as_ref()], bump, token::mint = mint, token::authority = vault)]
    pub vault_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = mint, token::authority = fader)]
    pub fader_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, has_one = vault)]
    pub position: Box<Account<'info, Position>>,
    #[account(init, payer = fader, space = 8 + Fade::INIT_SPACE, seeds = [FADE_SEED, position.key().as_ref(), fader.key().as_ref(), &nonce.to_le_bytes()], bump)]
    pub fade: Box<Account<'info, Fade>>,
    /// CHECK: Parsed by `oracle` for the position's market: Pyth for live markets, the sim oracle for SolSim.
    pub price_update: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ClaimFade<'info> {
    /// CHECK: Bound by `fade.fader` and only used to verify the payout account authority.
    pub fader: UncheckedAccount<'info>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut, seeds = [VAULT_SEED, mint.key().as_ref()], bump, has_one = mint)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [VAULT_TOKEN_SEED, vault.key().as_ref()], bump, token::mint = mint, token::authority = vault)]
    pub vault_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = mint, token::authority = fader)]
    pub fader_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, has_one = vault)]
    pub position: Box<Account<'info, Position>>,
    #[account(mut, seeds = [FADE_SEED, position.key().as_ref(), fader.key().as_ref(), &fade.nonce.to_le_bytes()], bump, has_one = position, has_one = fader)]
    pub fade: Box<Account<'info, Fade>>,
    pub token_program: Program<'info, Token>,
}

#[event]
pub struct FadeOpened {
    pub fade: Pubkey,
    pub position: Pubkey,
    pub fader: Pubkey,
    pub share_bps: u16,
    pub premium: u64,
    pub stake: u64,
}

#[event]
pub struct FadeClaimed {
    pub fade: Pubkey,
    pub position: Pubkey,
    pub fader: Pubkey,
    pub payout: u64,
}

pub(crate) fn share(amount: u64, bps: u16) -> u64 {
    debug_assert!(bps <= FULL_SHARE_BPS);
    (u128::from(amount) * u128::from(bps) / u128::from(FULL_SHARE_BPS)) as u64
}

pub(crate) fn open(
    ctx: Context<OpenFade>,
    nonce: u64,
    share_bps: u16,
    max_stake: u64,
) -> Result<()> {
    let a = ctx.accounts;
    let p = &mut a.position;
    require!(!a.vault.paused, PangoError::TradingPaused);
    require!(!p.settled, PangoError::AlreadySettled);
    require_keys_neq!(p.owner, a.fader.key(), PangoError::SelfFade);
    let filled = p
        .filled_bps
        .checked_add(share_bps)
        .ok_or(PangoError::InvalidFadeShare)?;
    require!(
        share_bps > 0 && filled <= FULL_SHARE_BPS,
        PangoError::InvalidFadeShare
    );
    let now = Clock::get()?.unix_timestamp;
    let left = p.expiry.checked_sub(now).ok_or(PangoError::CloseCutoff)?;
    require!(left > CLOSE_CUTOFF_SECONDS, PangoError::CloseCutoff);
    let vol = current_vol(&a.vault, p.market, now)?;
    let (price, _) = oracle::spot(&a.price_update, p.market, now)?;
    let mark = mark_value(&position_spread(p)?, price, p.duration_index, left, vol)
        .map_err(|_| error!(PangoError::PositionAccounting))?;
    let premium = share(mark, share_bps);
    let stake = share(p.reserve, share_bps)
        .checked_sub(premium)
        .ok_or(PangoError::PositionAccounting)?;
    require!(
        stake > 0 && stake <= max_stake,
        PangoError::InvalidFadeStake
    );
    token::transfer_checked(
        CpiContext::new(
            a.token_program.to_account_info(),
            TransferChecked {
                from: a.fader_token.to_account_info(),
                mint: a.mint.to_account_info(),
                to: a.vault_token.to_account_info(),
                authority: a.fader.to_account_info(),
            },
        ),
        stake,
        USDC_DECIMALS,
    )?;
    p.filled_bps = filled;
    a.fade.set_inner(Fade {
        position: p.key(),
        fader: a.fader.key(),
        nonce,
        share_bps,
        stake,
        premium,
        claimed: false,
        payout: 0,
    });
    emit!(FadeOpened {
        fade: a.fade.key(),
        position: p.key(),
        fader: a.fader.key(),
        share_bps,
        premium,
        stake,
    });
    Ok(())
}

pub(crate) fn claim(ctx: Context<ClaimFade>) -> Result<()> {
    let a = ctx.accounts;
    let p = &mut a.position;
    require!(p.settled, PangoError::FadePositionActive);
    require!(!a.fade.claimed, PangoError::FadeAlreadyClaimed);
    let claimed_bps = p
        .claimed_bps
        .checked_add(a.fade.share_bps)
        .ok_or(PangoError::PositionAccounting)?;
    require!(claimed_bps <= p.filled_bps, PangoError::PositionAccounting);
    let remainder = p
        .reserve
        .checked_sub(p.payout)
        .ok_or(PangoError::PositionAccounting)?;
    let payout = share(remainder, a.fade.share_bps);
    let outstanding = p
        .fade_claims_locked
        .checked_sub(payout)
        .ok_or(PangoError::PositionAccounting)?;
    // The last claim releases dust from flooring individual portions.
    let next_locked = if claimed_bps == p.filled_bps {
        0
    } else {
        outstanding
    };
    let total = a
        .vault
        .total_locked
        .checked_sub(p.fade_claims_locked - next_locked)
        .ok_or(PangoError::PositionAccounting)?;
    let remaining = a
        .vault_token
        .amount
        .checked_sub(payout)
        .ok_or(PangoError::PositionAccounting)?;
    require!(remaining >= total, PangoError::PositionAccounting);
    if payout > 0 {
        transfer_from_vault(
            &a.token_program,
            &a.mint,
            &a.vault,
            &a.vault_token,
            &a.fader_token,
            ctx.bumps.vault,
            payout,
        )?;
    }
    a.vault.total_locked = total;
    p.fade_claims_locked = next_locked;
    p.claimed_bps = claimed_bps;
    a.fade.payout = payout;
    a.fade.claimed = true;
    emit!(FadeClaimed {
        fade: a.fade.key(),
        position: p.key(),
        fader: a.fader.key(),
        payout,
    });
    Ok(())
}
