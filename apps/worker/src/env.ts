import { readFileSync } from 'node:fs';
import anchor from '@coral-xyz/anchor';
import { Connection, Keypair } from '@solana/web3.js';
import { createPangoProgram } from '@pango/sdk';

/** A keypair from `<NAME>_SECRET` (JSON byte array, for hosts) or `<NAME>_PATH` (file, for local runs). */
export function keypair(name: string): Keypair {
  const secret = process.env[`${name}_SECRET`] ?? readFileSync(required(`${name}_PATH`), 'utf8');
  return Keypair.fromSecretKey(Uint8Array.from(JSON.parse(secret)));
}

export function required(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
}

export const connection = new Connection(process.env.SOLANA_RPC_URL ?? 'https://api.devnet.solana.com', 'confirmed');

export function pango(signer: Keypair) {
  const provider = new anchor.AnchorProvider(connection, new anchor.Wallet(signer), { commitment: 'confirmed' });
  return { provider, program: createPangoProgram(provider) };
}

export const log = (msg: string, extra: Record<string, unknown> = {}) =>
  console.log(JSON.stringify({ t: new Date().toISOString(), msg, ...extra }));
