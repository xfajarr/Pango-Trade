import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { HTTPException } from 'hono/http-exception';
import bs58 from 'bs58';
import { verifySignIn } from '@solana/wallet-standard-util';
import type { SolanaSignInInput } from '@solana/wallet-standard-features';

export const CHALLENGE_COOKIE_SECONDS = 5 * 60;
export const SESSION_COOKIE_SECONDS = 7 * 24 * 60 * 60;

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function sha256Hex(value: Uint8Array): string {
  return createHash('sha256').update(value).digest('hex');
}

function decodeWalletAddress(value: unknown): Uint8Array | null {
  if (typeof value !== 'string' || value.length < 32 || value.length > 44) return null;
  try {
    const publicKey = bs58.decode(value);
    return publicKey.length === 32 && bs58.encode(publicKey) === value ? publicKey : null;
  } catch {
    return null;
  }
}

function decodeCookieSecret(value: string | undefined): Uint8Array | null {
  if (!value || value.length !== 43) return null;
  const bytes = Buffer.from(value, 'base64url');
  return bytes.length === 32 && bytes.toString('base64url') === value ? bytes : null;
}

function decodeBase64(value: unknown, maxBytes: number): Uint8Array | null {
  const maxLength = Math.ceil(maxBytes / 3) * 4;
  if (typeof value !== 'string' || value.length === 0 || value.length > maxLength || value.length % 4 !== 0 || !BASE64_PATTERN.test(value)) {
    return null;
  }
  const bytes = Buffer.from(value, 'base64');
  return bytes.length > 0 && bytes.length <= maxBytes && bytes.toString('base64') === value ? bytes : null;
}

export function parseChallengeRequest(body: unknown): string {
  const walletAddress = isRecord(body) ? body.walletAddress : undefined;
  if (typeof walletAddress !== 'string') throw new HTTPException(400, { message: 'walletAddress is required' });
  if (!decodeWalletAddress(walletAddress)) throw new HTTPException(400, { message: 'walletAddress must be a canonical Solana public key' });
  return walletAddress;
}

export function parseProof(body: unknown) {
  if (!isRecord(body)) throw new HTTPException(400, { message: 'JSON object body is required' });
  if (typeof body.challengeId !== 'string' || !UUID_PATTERN.test(body.challengeId)) {
    throw new HTTPException(400, { message: 'challengeId must be a UUID' });
  }
  if (typeof body.walletAddress !== 'string') {
    throw new HTTPException(400, { message: 'walletAddress is required' });
  }
  const walletAddress = body.walletAddress;
  const publicKey = decodeWalletAddress(walletAddress);
  if (!publicKey) throw new HTTPException(400, { message: 'walletAddress must be a canonical Solana public key' });
  const signedMessage = decodeBase64(body.signedMessage, 1024);
  if (!signedMessage) throw new HTTPException(400, { message: 'signedMessage must be canonical base64 up to 1024 bytes' });
  const signature = decodeBase64(body.signature, 64);
  if (!signature || signature.length !== 64) {
    throw new HTTPException(400, { message: 'signature must be canonical base64 for 64 bytes' });
  }
  return { challengeId: body.challengeId, walletAddress, publicKey, signedMessage, signature };
}

export function isValidProof(input: SolanaSignInInput, proof: ReturnType<typeof parseProof>): boolean {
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
  const expiresAt = new Date(now.getTime() + CHALLENGE_COOKIE_SECONDS * 1000);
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
