use anchor_lang::prelude::*;

use crate::error::PangoError;
use crate::program::Pango;

pub(crate) const SIM_ORACLE_SEED: &[u8] = b"sim_oracle";
const RING: usize = 512;
const MAX_BATCH: usize = 64;

#[zero_copy]
#[repr(C)]
pub struct SimEntry {
    pub time: i64,
    pub price: u64,
}

#[account(zero_copy)]
#[repr(C)]
pub struct SimOracle {
    pub authority: Pubkey,
    pub latest_time: i64,
    pub latest_price: u64,
    pub entries: [SimEntry; RING],
}

#[derive(Accounts)]
pub struct InitSimOracle<'info> {
    #[account(mut)]
    pub admin: Signer<'info>,
    #[account(constraint = program.programdata_address()? == Some(program_data.key()) @ PangoError::InvalidUpgradeAuthority)]
    pub program: Program<'info, Pango>,
    #[account(constraint = program_data.upgrade_authority_address == Some(admin.key()) @ PangoError::InvalidUpgradeAuthority)]
    pub program_data: Account<'info, ProgramData>,
    #[account(init, payer = admin, space = 8 + std::mem::size_of::<SimOracle>(), seeds = [SIM_ORACLE_SEED], bump)]
    pub sim_oracle: AccountLoader<'info, SimOracle>,
    pub system_program: Program<'info, System>,
}

#[derive(Accounts)]
pub struct SetSimPrices<'info> {
    pub authority: Signer<'info>,
    #[account(mut, seeds = [SIM_ORACLE_SEED], bump)]
    pub sim_oracle: AccountLoader<'info, SimOracle>,
}

pub(crate) fn init(ctx: Context<InitSimOracle>, authority: Pubkey) -> Result<()> {
    ctx.accounts.sim_oracle.load_init()?.authority = authority;
    Ok(())
}

pub(crate) fn set_prices(ctx: Context<SetSimPrices>, start: i64, prices: Vec<u64>) -> Result<()> {
    let mut o = ctx.accounts.sim_oracle.load_mut()?;
    require_keys_eq!(o.authority, ctx.accounts.authority.key(), PangoError::NotSimAuthority);
    let count = prices.len() as i64;
    let last = start + count - 1;
    require!(
        !prices.is_empty()
            && prices.len() <= MAX_BATCH
            && start > o.latest_time
            && last <= Clock::get()?.unix_timestamp
            && prices.iter().all(|p| *p > 0),
        PangoError::InvalidSimPrices
    );
    for (i, price) in prices.iter().enumerate() {
        let time = start + i as i64;
        o.entries[slot(time)] = SimEntry { time, price: *price };
    }
    o.latest_time = last;
    o.latest_price = prices[prices.len() - 1];
    Ok(())
}

fn slot(time: i64) -> usize {
    time.rem_euclid(RING as i64) as usize
}

fn data<'a>(account: &'a AccountInfo) -> Result<std::cell::Ref<'a, &'a mut [u8]>> {
    require_keys_eq!(*account.owner, crate::ID, ErrorCode::AccountOwnedByWrongProgram);
    let data = account.try_borrow_data()?;
    require!(
        data.len() >= 8 + std::mem::size_of::<SimOracle>() && data[..8] == *SimOracle::DISCRIMINATOR,
        ErrorCode::AccountDiscriminatorMismatch
    );
    Ok(data)
}

fn word(data: &[u8], offset: usize) -> [u8; 8] {
    data[offset..offset + 8].try_into().unwrap()
}

const LATEST_TIME: usize = 8 + 32;
const ENTRIES: usize = LATEST_TIME + 16;

pub(crate) fn latest(account: &AccountInfo) -> Result<(u64, i64)> {
    let d = data(account)?;
    Ok((
        u64::from_le_bytes(word(&d, LATEST_TIME + 8)),
        i64::from_le_bytes(word(&d, LATEST_TIME)),
    ))
}

pub(crate) fn at(account: &AccountInfo, time: i64) -> Result<Option<u64>> {
    let d = data(account)?;
    let at = ENTRIES + slot(time) * 16;
    Ok((i64::from_le_bytes(word(&d, at)) == time).then(|| u64::from_le_bytes(word(&d, at + 8))))
}
