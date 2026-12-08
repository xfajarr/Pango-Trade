use anchor_lang::prelude::*;
use anchor_spl::token::{self, Mint, Token, TokenAccount, TransferChecked};

mod config;
mod state;

use crate::error::PangoError as VaultError;
use crate::program::Pango;
use config::{DEVNET_USDC_MINT, USDC_DECIMALS, VAULT_SEED, VAULT_TOKEN_SEED};
use state::Vault;

#[derive(Accounts)]
pub struct InitializeVault<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ VaultError::InvalidUpgradeAuthority)]
    pub program: Program<'info, Pango>,
    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ VaultError::InvalidUpgradeAuthority)]
    pub program_data: Account<'info, ProgramData>,
    #[account(address = DEVNET_USDC_MINT @ VaultError::InvalidMint, constraint = mint.decimals == USDC_DECIMALS @ VaultError::InvalidMint)]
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
    let mint = accounts.mint.key();
    let bump = [ctx.bumps.vault];
    let signer = [VAULT_SEED, mint.as_ref(), bump.as_ref()];
    token::transfer_checked(
        CpiContext::new_with_signer(
            accounts.token_program.to_account_info(),
            TransferChecked {
                from: accounts.vault_token.to_account_info(),
                mint: accounts.mint.to_account_info(),
                to: accounts.admin_token.to_account_info(),
                authority: accounts.vault.to_account_info(),
            },
            &[&signer],
        ),
        amount,
        USDC_DECIMALS,
    )
}
