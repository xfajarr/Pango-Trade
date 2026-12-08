use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

pub(crate) mod config;
pub(crate) mod state;

use crate::error::PangoError as VaultError;
use crate::program::Pango;
use config::{ALLOWED_MINTS, USDC_DECIMALS, VAULT_SEED, VAULT_TOKEN_SEED};
use crate::market::MARKET_COUNT;
use state::Vault;

#[derive(Accounts)]
pub struct InitializeVault<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ VaultError::InvalidUpgradeAuthority)]
    pub program: Program<'info, Pango>,
    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ VaultError::InvalidUpgradeAuthority)]
    pub program_data: Account<'info, ProgramData>,
    #[account(constraint = ALLOWED_MINTS.contains(&mint.key()) @ VaultError::InvalidMint, constraint = mint.decimals == USDC_DECIMALS @ VaultError::InvalidMint)]
    pub mint: Account<'info, Mint>,
    #[account(init, payer = admin, space = 8 + Vault::INIT_SPACE, seeds = [VAULT_SEED, mint.key().as_ref()], bump)]
    pub vault: Account<'info, Vault>,
    #[account(init, payer = admin, seeds = [VAULT_TOKEN_SEED, vault.key().as_ref()], bump, token::mint = mint, token::authority = vault)]
    pub vault_token: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct ManageVault<'info> {
    pub admin: Signer<'info>,
    pub mint: Account<'info, Mint>,
    #[account(seeds = [VAULT_SEED, mint.key().as_ref()], bump, has_one = admin, has_one = mint)]
    pub vault: Account<'info, Vault>,
    #[account(mut, seeds = [VAULT_TOKEN_SEED, vault.key().as_ref()], bump, token::mint = mint, token::authority = vault)]
    pub vault_token: Account<'info, TokenAccount>,
    #[account(mut, token::mint = mint, token::authority = admin)]
    pub admin_token: Account<'info, TokenAccount>,
    pub token_program: Program<'info, Token>,
}

pub(crate) fn initialize(ctx: Context<InitializeVault>) -> Result<()> {
    ctx.accounts.vault.set_inner(Vault {
        admin: ctx.accounts.admin.key(),
        mint: ctx.accounts.mint.key(),
        total_locked: 0,
        side_locked: [0; 2],
        paused: true,
        vol_bps: [0; MARKET_COUNT],
        vol_updated_at: 0,
    });
    Ok(())
}

pub(crate) fn fund(ctx: Context<ManageVault>, amount: u64) -> Result<()> {
    require!(amount > 0, VaultError::InvalidAmount);
    let accounts = ctx.accounts;
    token::transfer_checked(
        CpiContext::new(
            accounts.token_program.to_account_info(),
            TransferChecked {
                from: accounts.admin_token.to_account_info(),
                mint: accounts.mint.to_account_info(),
                to: accounts.vault_token.to_account_info(),
                authority: accounts.admin.to_account_info(),
            },
        ),
        amount,
        USDC_DECIMALS,
    )
}

pub(crate) fn withdraw(ctx: Context<ManageVault>, amount: u64) -> Result<()> {
    require!(amount > 0, VaultError::InvalidAmount);
    let accounts = ctx.accounts;
    let remaining = accounts
        .vault_token
        .amount
        .checked_sub(amount)
        .ok_or(VaultError::InsufficientAvailableBalance)?;
    require!(
        remaining >= accounts.vault.total_locked,
        VaultError::InsufficientAvailableBalance
    );
    transfer_from_vault(
        &accounts.token_program,
        &accounts.mint,
        &accounts.vault,
        &accounts.vault_token,
        &accounts.admin_token,
        ctx.bumps.vault,
        amount,
    )
}

pub(crate) fn transfer_from_vault<'info>(
    token_program: &Program<'info, Token>,
    mint: &Account<'info, Mint>,
    vault: &Account<'info, Vault>,
    source: &Account<'info, TokenAccount>,
    destination: &Account<'info, TokenAccount>,
    vault_bump: u8,
    amount: u64,
) -> Result<()> {
    let mint_key = mint.key();
    let bump = [vault_bump];
    let signer = [VAULT_SEED, mint_key.as_ref(), bump.as_ref()];
    token::transfer_checked(
        CpiContext::new_with_signer(
            token_program.to_account_info(),
            TransferChecked {
                from: source.to_account_info(),
                mint: mint.to_account_info(),
                to: destination.to_account_info(),
                authority: vault.to_account_info(),
            },
            &[&signer],
        ),
        amount,
        USDC_DECIMALS,
    )
}
