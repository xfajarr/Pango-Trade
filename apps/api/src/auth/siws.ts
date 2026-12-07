import { createHash, randomBytes, randomUUID } from 'node:crypto';
import bs58 from 'bs58';
import { verifySignIn } from '@solana/wallet-standard-util';
import type { SolanaSignInInput } from '@solana/wallet-standard-features';

export const CHALLENGE_TTL_SECONDS = 5 * 60;
export const SESSION_TTL_SECONDS = 7 * 24 * 60 * 60;

const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export type SignedProof = {
  walletAddress: string;
  publicKey: Uint8Array;
  signedMessage: Uint8Array;
  signature: Uint8Array;
};

function sha256Hex(value: Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

export function decodeWalletAddress(value: unknown): Uint8Array | null {
  if (typeof value !== 'string' || value.length < 32 || value.length > 44) return null;
  try {
    const publicKey = bs58.decode(value);
    return publicKey.length === 32 && bs58.encode(publicKey) === value ? publicKey : null;
  } catch {
    return null;
  }
}

export function decodeBase64(value: unknown, maxBytes: number): Uint8Array | null {
  const maxLength = Math.ceil(maxBytes / 3) * 4;
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength || value.length % 4 !== 0 || !BASE64_PATTERN.test(value)) {
    return null;
  }
  const bytes = Buffer.from(value, 'base64');
  return bytes.length > 0 && bytes.length <= maxBytes && bytes.toString('base64') === value ? bytes : null;
}

function decodeCookieSecret(value: string | undefined): Uint8Array | null {
  if (!value || value.length !== 43) return null;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.length === 32 && bytes.toString('base64url') === value ? bytes : null;
}

export function hashCookieToken(value: string | undefined): string | null {
  const bytes = decodeCookieSecret(value);
  return bytes ? sha256Hex(bytes) : null;
}

export function newCookieToken() {
  const bytes = randomBytes(32);
  return { value: bytes.toString('base64url'), hash: sha256Hex(bytes) };
}

export function createChallenge(walletAddress: string, origin: string, chainId: string) {
  const now = new Date();
  const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_SECONDS * 1000);
  const input: SolanaSignInInput = {
    domain: new URL(origin).host,
    uri: origin,
    address: walletAddress,
    statement: 'Sign in to Pango. This does not authorize a transaction.',
    version: '1',
    chainId,
    nonce: randomBytes(16).toString('hex'),
    issuedAt: now.toISOString(),
    expirationTime: expiresAt.toISOString(),
  };
  return { id: randomUUID(), input, expiresAt };
}

export function isValidProof(input: SolanaSignInInput, proof: SignedProof): boolean {
  if (proof.walletAddress !== input.address) return false;
  try {
    return verifySignIn(input, {
      account: { address: proof.walletAddress, publicKey: proof.publicKey, chains: [], features: [] },
      signedMessage: proof.signedMessage,
      signature: proof.signature,
    });
  } catch {
    return false;
  }
}
