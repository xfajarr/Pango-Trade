import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { type Connection, type Keypair, LAMPORTS_PER_SOL, type PublicKey, sendAndConfirmTransaction, SystemProgram, Transaction } from '@solana/web3.js';
import { MINTS } from '@pango/sdk';

export const DRIP_USD = 1_000;
export const DRIP_SOL = 0.02;
const LOW_SOL = 0.01 * LAMPORTS_PER_SOL;

/** Mints pangoUSD to the wallet and tops up SOL for rent and fees when it is nearly empty. */
export async function drip(connection: Connection, faucet: Keypair, wallet: PublicKey, allowSol: boolean) {
  const ata = getAssociatedTokenAddressSync(MINTS.pangoUsd, wallet);
  const tx = new Transaction().add(
    createAssociatedTokenAccountIdempotentInstruction(faucet.publicKey, ata, wallet, MINTS.pangoUsd),
    createMintToInstruction(MINTS.pangoUsd, ata, faucet.publicKey, DRIP_USD * 1_000_000),
  );
  const sendSol = allowSol && (await connection.getBalance(wallet)) < LOW_SOL;
  if (sendSol) {
    tx.add(SystemProgram.transfer({ fromPubkey: faucet.publicKey, toPubkey: wallet, lamports: DRIP_SOL * LAMPORTS_PER_SOL }));
  }
  const signature = await sendAndConfirmTransaction(connection, tx, [faucet], { commitment: 'confirmed' });
  return { signature, usd: DRIP_USD, sol: sendSol ? DRIP_SOL : 0 };
}
