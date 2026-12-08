// Devnet smoke test: a fresh trader gets SOL + pangoUSD and opens a 15m long, so the keeper can settle it.
import anchor from '@coral-xyz/anchor';
import { createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync, mintTo, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { ComputeBudgetProgram, Keypair, LAMPORTS_PER_SOL, SystemProgram, Transaction } from '@solana/web3.js';
import { MINTS, PYTH_FEEDS, marketArg, positionAddress, vaultAddress, vaultTokenAddress, type Market } from '@pango/sdk';
import { connection, keypair, log, pango } from './env.ts';

const admin = keypair('PANGO_ADMIN');
const faucet = keypair('PANGO_FAUCET');
const trader = Keypair.generate();
const market = (process.env.MARKET ?? 'SolUsd') as Market;
const mint = MINTS.pangoUsd;
const ata = getAssociatedTokenAddressSync(mint, trader.publicKey);

await pango(admin).provider.sendAndConfirm(new Transaction().add(
  SystemProgram.transfer({ fromPubkey: admin.publicKey, toPubkey: trader.publicKey, lamports: 0.02 * LAMPORTS_PER_SOL }),
  createAssociatedTokenAccountIdempotentInstruction(admin.publicKey, ata, trader.publicKey, mint),
));
await mintTo(connection, admin, mint, ata, faucet, 100_000_000);

const { program } = pango(trader);
const nonce = BigInt(Date.now());
const vault = vaultAddress(mint);
const sig = await program.methods.openPosition({
  nonce: new anchor.BN(nonce.toString()), market: marketArg(market), side: { long: {} }, leverage: 5, durationIndex: 0,
  collateral: new anchor.BN(20_000_000), limitPrice: new anchor.BN('1000000000000000'), minQuantityNanos: new anchor.BN(0),
}).accountsPartial({
  owner: trader.publicKey, mint, vault, vaultToken: vaultTokenAddress(vault), ownerToken: ata,
  position: positionAddress(trader.publicKey, nonce), priceUpdate: PYTH_FEEDS[market].account,
  tokenProgram: TOKEN_PROGRAM_ID, systemProgram: SystemProgram.programId,
}).preInstructions([ComputeBudgetProgram.setComputeUnitLimit({ units: 400_000 })]).rpc();

const position = positionAddress(trader.publicKey, nonce);
const p = await program.account.position.fetch(position);
log('opened', {
  sig, position: position.toBase58(), trader: trader.publicKey.toBase58(), market,
  entry: p.entryPrice.toNumber() / 1e6, floor: p.floor.toNumber() / 1e6, cap: p.cap.toNumber() / 1e6,
  reserve: p.reserve.toNumber() / 1e6, expiry: new Date(p.expiry.toNumber() * 1000).toISOString(),
});
