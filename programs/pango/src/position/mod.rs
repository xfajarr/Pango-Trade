use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

pub(crate) mod config;
pub(crate) mod state;

use crate::error::PangoError;
use crate::fade::share;
use crate::spread::quote::{
    buyback_value, duration_seconds, entry_quote, mark_value, valid_volatility,
};
use crate::spread::{Spread, SpreadSide};
use crate::vault::config::{USDC_DECIMALS, VAULT_SEED, VAULT_TOKEN_SEED};
use crate::vault::{state::Vault, transfer_from_vault};
use crate::market::MARKET_COUNT;
use crate::{oracle, OracleMarket};
use config::*;
use state::Position;

#[derive(AnchorSerialize, AnchorDeserialize)]
pub struct OpenPositionArgs {
    pub nonce: u64,
    pub market: OracleMarket,
    pub side: SpreadSide,
    pub leverage: u8,
    pub duration_index: u8,
    pub collateral: u64,
    pub limit_price: u64,
    pub min_quantity_nanos: u64,
}

#[derive(Accounts)]
pub struct ConfigurePerps<'info> {
    pub admin: Signer<'info>,
    #[account(mut, seeds = [VAULT_SEED, vault.mint.as_ref()], bump, has_one = admin)]
    pub vault: Account<'info, Vault>,
}

#[derive(Accounts)]
#[instruction(args: OpenPositionArgs)]
pub struct OpenPosition<'info> {
    #[account(mut)]
    pub owner: Signer<'info>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut, seeds = [VAULT_SEED, mint.key().as_ref()], bump, has_one = mint)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [VAULT_TOKEN_SEED, vault.key().as_ref()], bump, token::mint = mint, token::authority = vault)]
    pub vault_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = mint, token::authority = owner)]
    pub owner_token: Box<Account<'info, TokenAccount>>,
    #[account(init, payer = owner, space = 8 + Position::INIT_SPACE, seeds = [POSITION_SEED, owner.key().as_ref(), &args.nonce.to_le_bytes()], bump)]
    pub position: Box<Account<'info, Position>>,
    /// CHECK: Parsed by `oracle` for the position's market: Pyth for live markets, the sim oracle for SolSim.
    pub price_update: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SettlePosition<'info> {
    /// CHECK: Bound by `position.owner` and only used to verify the payout account authority.
    pub owner: UncheckedAccount<'info>,
    pub mint: Box<Account<'info, Mint>>,
    #[account(mut, seeds = [VAULT_SEED, mint.key().as_ref()], bump, has_one = mint)]
    pub vault: Box<Account<'info, Vault>>,
    #[account(mut, seeds = [VAULT_TOKEN_SEED, vault.key().as_ref()], bump, token::mint = mint, token::authority = vault)]
    pub vault_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, token::mint = mint, token::authority = owner)]
    pub owner_token: Box<Account<'info, TokenAccount>>,
    #[account(mut, seeds = [POSITION_SEED, owner.key().as_ref(), &position.nonce.to_le_bytes()], bump, has_one = owner, has_one = vault)]
    pub position: Box<Account<'info, Position>>,
    /// CHECK: Parsed by `oracle` for the position's market: Pyth for live markets, the sim oracle for SolSim.
    pub price_update: UncheckedAccount<'info>,
    pub token_program: Program<'info, Token>,
}

#[derive(Accounts)]
pub struct ClosePosition<'info> {
    pub trader: Signer<'info>,
    pub settlement: SettlePosition<'info>,
}

#[event]
pub struct PositionOpened {
    pub position: Pubkey,
    pub owner: Pubkey,
    pub market: OracleMarket,
    pub side: SpreadSide,
    pub entry_price: u64,
    pub collateral: u64,
    pub reserve: u64,
    pub expiry: i64,
}

#[event]
pub struct PositionSettled {
    pub position: Pubkey,
    pub owner: Pubkey,
    pub settlement_price: u64,
    pub publish_time: i64,
    pub payout: u64,
}

#[event]
pub struct PositionClosed {
    pub position: Pubkey,
    pub owner: Pubkey,
    pub price: u64,
    pub publish_time: i64,
    pub payout: u64,
}

pub(crate) fn current_vol(vault: &Vault, market: OracleMarket, now: i64) -> Result<u32> {
    require!(
        vault.vol_updated_at > 0
            && vault.vol_updated_at <= now
            && now - vault.vol_updated_at <= VOL_MAX_AGE_SECONDS,
        PangoError::StaleVolatility
    );
    Ok(vault.vol_bps[market.vol_index()])
}

pub(crate) fn position_spread(p: &Position) -> Result<Spread> {
    Spread::new(p.side, p.floor, p.cap, p.quantity_nanos)
        .map_err(|_| error!(PangoError::PositionAccounting))
}

fn side_index(side: SpreadSide) -> usize {
    match side {
        SpreadSide::Long => 0,
        SpreadSide::Short => 1,
    }
}

pub(crate) fn configure(
    ctx: Context<ConfigurePerps>,
    paused: bool,
    vol_bps: [u32; MARKET_COUNT],
) -> Result<()> {
    require!(
        vol_bps.iter().all(|v| valid_volatility(*v)),
        PangoError::InvalidVolatility
    );
    let vault = &mut ctx.accounts.vault;
    vault.paused = paused;
    vault.vol_bps = vol_bps;
    vault.vol_updated_at = Clock::get()?.unix_timestamp;
    Ok(())
}

pub(crate) fn open(ctx: Context<OpenPosition>, args: OpenPositionArgs) -> Result<()> {
    let a = ctx.accounts;
    require!(!a.vault.paused, PangoError::TradingPaused);
    let now = Clock::get()?.unix_timestamp;
    let vol = current_vol(&a.vault, args.market, now)?;
    require!(
        (args.duration_index == SIM_DURATION_INDEX) == (args.market == OracleMarket::SolSim),
        PangoError::InvalidPositionTerms
    );
    let (entry_price, _) = oracle::spot(&a.price_update, args.market, now)?;
    let within_limit = match args.side {
        SpreadSide::Long => entry_price <= args.limit_price,
        SpreadSide::Short => entry_price >= args.limit_price,
    };
    require!(
        args.limit_price > 0 && within_limit,
        PangoError::SlippageExceeded
    );
    let q = entry_quote(
        args.side,
        entry_price,
        args.leverage,
        args.duration_index,
        args.collateral,
        vol,
    )
    .map_err(|_| error!(PangoError::InvalidPositionTerms))?;
    require!(
        q.quantity_nanos >= args.min_quantity_nanos,
        PangoError::SlippageExceeded
    );
    let secs = duration_seconds(args.duration_index)
        .map_err(|_| error!(PangoError::InvalidPositionTerms))?;
    let expiry = now
        .checked_add(secs)
        .ok_or(PangoError::PositionAccounting)?;
    let reserve = q.reserve_micro_usdc;
    let idx = side_index(args.side);
    let total = a
        .vault
        .total_locked
        .checked_add(reserve)
        .ok_or(PangoError::PositionAccounting)?;
    let side = a.vault.side_locked[idx]
        .checked_add(reserve)
        .ok_or(PangoError::PositionAccounting)?;
    let equity = a
        .vault_token
        .amount
        .checked_add(args.collateral)
        .ok_or(PangoError::PositionAccounting)?;
    require!(
        u128::from(total) * BPS <= u128::from(equity) * MAX_UTILIZATION_BPS
            && u128::from(side) * BPS <= u128::from(equity) * MAX_SIDE_BPS,
        PangoError::UtilizationExceeded
    );
    token::transfer_checked(
        CpiContext::new(
            a.token_program.to_account_info(),
            TransferChecked {
                from: a.owner_token.to_account_info(),
                mint: a.mint.to_account_info(),
                to: a.vault_token.to_account_info(),
                authority: a.owner.to_account_info(),
            },
        ),
        args.collateral,
        USDC_DECIMALS,
    )?;
    a.vault.total_locked = total;
    a.vault.side_locked[idx] = side;
    a.position.set_inner(Position {
        owner: a.owner.key(),
        vault: a.vault.key(),
        nonce: args.nonce,
        market: args.market,
        side: args.side,
        leverage: args.leverage,
        duration_index: args.duration_index,
        collateral: args.collateral,
        fee: q.fee,
        entry_price,
        floor: q.floor,
        cap: q.cap,
        quantity_nanos: q.quantity_nanos,
        reserve,
        expiry,
        settled: false,
        settlement_price: 0,
        payout: 0,
        closed_early: false,
        filled_bps: 0,
        claimed_bps: 0,
        fade_claims_locked: 0,
    });
    emit!(PositionOpened {
        position: a.position.key(),
        owner: a.owner.key(),
        market: args.market,
        side: args.side,
        entry_price,
        collateral: args.collateral,
        reserve,
        expiry,
    });
    Ok(())
}

pub(crate) fn settle(ctx: Context<SettlePosition>) -> Result<()> {
    let a = ctx.accounts;
    let p = &a.position;
    require!(!p.settled, PangoError::AlreadySettled);
    let (price, publish_time) = oracle::expiry_price(
        &a.price_update,
        p.market,
        p.expiry,
        Clock::get()?.unix_timestamp,
    )?;
    let payout = position_spread(p)?
        .payout_micro_usdc(price)
        .map_err(|_| error!(PangoError::PositionAccounting))?;
    finalize(a, ctx.bumps.vault, price, payout, false)?;
    emit!(PositionSettled {
        position: a.position.key(),
        owner: a.owner.key(),
        settlement_price: price,
        publish_time,
        payout,
    });
    Ok(())
}

pub(crate) fn close(ctx: Context<ClosePosition>, min_payout: u64) -> Result<()> {
    let a = &mut ctx.accounts.settlement;
    let p = &a.position;
    require_keys_eq!(
        ctx.accounts.trader.key(),
        p.owner,
        PangoError::NotPositionOwner
    );
    require!(!p.settled, PangoError::AlreadySettled);
    let now = Clock::get()?.unix_timestamp;
    let left = p.expiry.checked_sub(now).ok_or(PangoError::CloseCutoff)?;
    require!(left > CLOSE_CUTOFF_SECONDS, PangoError::CloseCutoff);
    let vol = current_vol(&a.vault, p.market, now)?;
    let (price, publish_time) = oracle::spot(&a.price_update, p.market, now)?;
    let mark = mark_value(&position_spread(p)?, price, p.duration_index, left, vol)
        .map_err(|_| error!(PangoError::PositionAccounting))?;
    let payout = buyback_value(mark);
    require!(payout >= min_payout, PangoError::SlippageExceeded);
    finalize(a, ctx.bumps.settlement.vault, price, payout, true)?;
    emit!(PositionClosed {
        position: a.position.key(),
        owner: a.owner.key(),
        price,
        publish_time,
        payout,
    });
    Ok(())
}

fn finalize(
    a: &mut SettlePosition<'_>,
    vault_bump: u8,
    price: u64,
    payout: u64,
    closed_early: bool,
) -> Result<()> {
    let p = &mut a.position;
    require!(payout <= p.reserve, PangoError::PositionAccounting);
    let fade_claims_locked = share(p.reserve - payout, p.filled_bps);
    let idx = side_index(p.side);
    let total = a
        .vault
        .total_locked
        .checked_sub(p.reserve)
        .and_then(|total| total.checked_add(fade_claims_locked))
        .ok_or(PangoError::PositionAccounting)?;
    let side = a.vault.side_locked[idx]
        .checked_sub(p.reserve)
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
            &a.owner_token,
            vault_bump,
            payout,
        )?;
    }
    a.vault.total_locked = total;
    a.vault.side_locked[idx] = side;
    p.settled = true;
    p.settlement_price = price;
    p.payout = payout;
    p.closed_early = closed_early;
    p.fade_claims_locked = fade_claims_locked;
    Ok(())
}
