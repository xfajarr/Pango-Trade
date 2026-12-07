import { z } from 'zod';
import { validator } from 'hono/validator';
import { decodeBase64, decodeWalletAddress } from './siws.js';

const wallet = z.string().transform((address, ctx) => {
  const publicKey = decodeWalletAddress(address);
  if (!publicKey) {
    ctx.addIssue({ code: 'custom', message: 'walletAddress must be a canonical Solana public key' });
    return z.NEVER;
  }
  return { address, publicKey };
});

const canonicalBytes = (maxBytes: number, exact = false) =>
  z.string().transform((value, ctx) => {
    const bytes = decodeBase64(value, maxBytes);
    if (!bytes || (exact && bytes.length !== maxBytes)) {
      ctx.addIssue({ code: 'custom', message: `must be canonical base64${exact ? ` for ${maxBytes} bytes` : ` up to ${maxBytes} bytes`}` });
      return z.NEVER;
    }
    return bytes;
  });

export const challengeBody = z.object({ walletAddress: wallet });

export const verifyBody = z.object({
  challengeId: z.uuid(),
  walletAddress: wallet,
  signedMessage: canonicalBytes(1024),
  signature: canonicalBytes(64, true),
});

export function validateJson<S extends z.ZodType>(schema: S) {
  return validator('json', (value, c) => {
    const result = schema.safeParse(value);
    return result.success ? result.data : c.json({ error: result.error.issues[0]?.message ?? 'Invalid request' }, 400);
  });
}
