import {
  createAssociatedTokenAccountIdempotentInstruction,
  createMintToInstruction,
  getAssociatedTokenAddressSync,
} from '@solana/spl-token';
import { type Connection, type Keypair, LAMPORTS_PER_SOL, type PublicKey, SystemProgram, Transaction } from '@solana/web3.js';
import { MINTS } from '@pango/sdk';

export const DRIP_USD = 1_000;
export const DRIP_SOL = 0.02;
const LOW_SOL = 0.01 * LAMPORTS_PER_SOL;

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
  const { blockhash, lastValidBlockHeight } = await connection.getLatestBlockhash('confirmed');
  tx.recentBlockhash = blockhash;
  tx.feePayer = faucet.publicKey;
  tx.sign(faucet);
  const signature = await connection.sendRawTransaction(tx.serialize());
  for (;;) {
    const { value } = await connection.getSignatureStatuses([signature]);
    const status = value[0];
    if (status?.err) throw new Error('Faucet transaction failed');
    if (status?.confirmationStatus === 'confirmed' || status?.confirmationStatus === 'finalized') break;
    if ((await connection.getBlockHeight('confirmed')) > lastValidBlockHeight) throw new Error('Faucet transaction expired');
    await new Promise((r) => setTimeout(r, 1_000));
  }
  return { signature, usd: DRIP_USD, sol: sendSol ? DRIP_SOL : 0 };
}
