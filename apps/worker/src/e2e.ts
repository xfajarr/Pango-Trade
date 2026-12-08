import anchor from '@coral-xyz/anchor';
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, mintTo, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { ComputeBudgetProgram, Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction } from '@solana/web3.js';
import { MINTS, PYTH_FEEDS, fadeAddress, marketArg, positionAddress, vaultAddress, vaultTokenAddress } from '@pango/sdk';
import { connection, keypair, log, pango } from './env.ts';

const admin = keypair('PANGO_ADMIN');
const faucet = keypair('PANGO_FAUCET');
const mint = MINTS.pangoUsd;
const vault = vaultAddress(mint);
const vaultAccounts = { mint, vault, vaultToken: vaultTokenAddress(vault), tokenProgram: TOKEN_PROGRAM_ID };
const budget = [ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 })];
const usd = (n: anchor.BN) => n.toNumber() / 1e6;

async function fundedWallet() {
  const w = Keypair.generate();
  const ata = getAssociatedTokenAddressSync(mint, w.publicKey);
  await pango(admin).provider.sendAndConfirm(new Transaction().add(
    SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: w.publicKey, lamports: 0.02 * LAMPORTS_PER_SOL }),
    createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, ata, w.publicKey, mint),
  ));
  await mintTo(connection, admin, mint, ata, faucet, 100_000_000);
  return { w, ata, program: pango(w).program };
}

const balance = async (ata: anchor.web3.PublicKey) => Number((await connection.getTokenAccountBalance(ata)).value.amount) / 1e6;

const trader = await fundedWallet();
const fader = await fundedWallet();
const market = 'SolUsd';
const nonce = BigInt(Date.now());
const position = positionAddress(trader.w.publicKey, nonce);

const openSig = await trader.program.methods.openPosition({
  nonce: new anchor.BN(nonce.toString()), market: marketArg(market), side: { long: {} }, leverage: 10, durationIndex: 1,
  collateral: new anchor.BN(20_000_000), limitPrice: new anchor.BN('1000000000000000'), minQuantityNanos: new anchor.BN(0),
}).accountsPartial({
  owner: trader.w.publicKey, ...vaultAccounts, ownerToken: trader.ata, position,
  priceUpdate: PYTH_FEEDS[market].account, systemProgram: SystemProgram.programId,
}).preInstructions(budget).rpc();
log('open', { sig: openSig });

const fadeNonce = BigInt(Date.now());
const fade = fadeAddress(position, fader.w.publicKey, fadeNonce);
const faderBefore = await balance(fader.ata);
const fadeSig = await fader.program.methods.openFade(new anchor.BN(fadeNonce.toString()), 5_000, new anchor.BN(100_000_000))
  .accountsPartial({
    fader: fader.w.publicKey, ...vaultAccounts, faderToken: fader.ata, position, fade,
    priceUpdate: PYTH_FEEDS[market].account, systemProgram: SystemProgram.programId,
  }).preInstructions(budget).rpc();
const f = await fader.program.account.fade.fetch(fade);
log('fade 50%', { sig: fadeSig, stake: usd(f.stake), premium: usd(f.premium), paid: +(faderBefore - (await balance(fader.ata))).toFixed(6) });

const traderBefore = await balance(trader.ata);
const closeSig = await trader.program.methods.closePosition(new anchor.BN(0)).accountsPartial({
  trader: trader.w.publicKey,
  settlement: { owner: trader.w.publicKey, ...vaultAccounts, ownerToken: trader.ata, position, priceUpdate: PYTH_FEEDS[market].account },
}).preInstructions(budget).rpc();
const p = await trader.program.account.position.fetch(position);
log('close early', { sig: closeSig, payout: usd(p.payout), received: +((await balance(trader.ata)) - traderBefore).toFixed(6), closedEarly: p.closedEarly });

const claimBefore = await balance(fader.ata);
const claimSig = await pango(admin).program.methods.claimFade().accountsPartial({
  fader: fader.w.publicKey, ...vaultAccounts, faderToken: fader.ata, position, fade,
}).rpc();
const claimed = await fader.program.account.fade.fetch(fade);
log('claim fade', {
  sig: claimSig, payout: usd(claimed.payout), received: +((await balance(fader.ata)) - claimBefore).toFixed(6),
  expected: +(0.5 * (usd(p.reserve) - usd(p.payout))).toFixed(6),
});
