import { Program, type Provider } from '@coral-xyz/anchor';
import { PublicKey } from '@solana/web3.js';
import idl from './generated/pango.json' with { type: 'json' };
import type { Pango } from './generated/pango.js';

export type { Pango } from './generated/pango.js';
export const pangoIdl = idl as Pango;
export const pangoProgramId = new PublicKey(pangoIdl.address);

export function createPangoProgram(provider: Provider): Program<Pango> {
  return new Program(pangoIdl, provider);
}
export * from './devnet.js';
export * from './sim.js';
