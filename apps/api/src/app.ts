import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { Hono, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import bs58 from 'bs58';
import type { Pool, PoolClient } from 'pg';
import { verifySignIn } from '@solana/wallet-standard-util';
import type { SolanaSignInInput, SolanaSignInOutput } from '@solana/wallet-standard-features';

export type AuthUser = {
  id: string;
  walletAddress: string;
  createdAt: string;
  lastLoginAt: string;
};

type AuthConfig = {
  pool: Pool;
  origin: string;
  chainId: string;
};

type UserRow = {
  id: string;
  wallet_address: string;
  created_at: Date | string;
  last_login_at: Date | string;
};

type ChallengeRow = {
  input: SolanaSignInInput;
};

const CHALLENGE_COOKIE_SECONDS = 5 * 60;
const SESSION_COOKIE_SECONDS = 7 * 24 * 60 * 60;
const GENERIC_VERIFY_ERROR = 'Invalid or expired sign-in request';
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const ALLOWED_CHAIN_IDS = new Set(['solana:devnet', 'solana:mainnet', 'solana:testnet']);

export function normalizeAuthOrigin(value: string): string {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('AUTH_ORIGIN must be a valid URL');
  }
  if (url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error('AUTH_ORIGIN must be a clean origin without credentials, path, query or fragment');
  }
  const localHttp = url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1');
  if (url.protocol !== 'https:' && !localHttp) {
    throw new Error('AUTH_ORIGIN must use HTTPS, except localhost or 127.0.0.1 HTTP');
  }
  return url.origin;
}

export function normalizeAuthChainId(value = 'solana:devnet'): string {
  if (!ALLOWED_CHAIN_IDS.has(value)) {
    throw new Error('AUTH_CHAIN_ID must be solana:devnet, solana:mainnet or solana:testnet');
  }
  return value;
}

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

function toIso(value: Date | string): string {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    walletAddress: row.wallet_address,
    createdAt: toIso(row.created_at),
    lastLoginAt: toIso(row.last_login_at),
  };
}

async function rollback(client: PoolClient): Promise<void> {
  await client.query('ROLLBACK').catch(() => undefined);
}

export function createApp(auth?: AuthConfig) {
  const app = new Hono();

  app.get('/health', (c) => c.json({ status: 'ok' }));
  app.use('/api/auth/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  });

  if (!auth) {
    app.all('/api/auth/*', (c) => c.json({ error: 'Authentication unavailable' }, 503));
  } else {
    const pool = auth.pool;
    const origin = normalizeAuthOrigin(auth.origin);
    const chainId = normalizeAuthChainId(auth.chainId);
    const secureCookies = new URL(origin).protocol === 'https:';
    const sessionCookieName = secureCookies ? '__Host-pango_session' : 'pango_session';
    const challengeCookieName = secureCookies ? '__Host-pango_challenge' : 'pango_challenge';
    const cookieOptions = {
      httpOnly: true,
      sameSite: 'Lax' as const,
      path: '/',
      secure: secureCookies,
    };

    async function allowRate(scope: string, limit: number): Promise<boolean> {
      const result = await pool.query(
        `INSERT INTO auth_rate_limits (scope, bucket, count)
         VALUES ($1, date_trunc('minute', now()), 1)
         ON CONFLICT (scope, bucket)
         DO UPDATE SET count = auth_rate_limits.count + 1
         WHERE auth_rate_limits.count < $2
         RETURNING count`,
        [scope, limit],
      );
      return result.rowCount === 1;
    }

    async function rateLimitExceeded(action: 'challenge' | 'verify', scope: string): Promise<boolean> {
      if (!(await allowRate(`${action}:global`, 600))) return true;
      return !(await allowRate(scope, 10));
    }

    const requireOrigin: MiddlewareHandler = async (c, next) => {
      if (c.req.header('origin') !== origin) return c.json({ error: 'Invalid Origin' }, 403);
      await next();
    };

    const requireJson: MiddlewareHandler = async (c, next) => {
      const contentType = c.req.header('content-type')?.split(';', 1)[0].trim().toLowerCase();
      if (contentType !== 'application/json') return c.json({ error: 'Content-Type must be application/json' }, 415);
      await next();
    };

    const jsonBodyLimit = bodyLimit({
      maxSize: 4096,
      onError: (c) => c.json({ error: 'Request body too large' }, 413),
    });

    app.post('/api/auth/challenge', requireOrigin, requireJson, jsonBodyLimit, async (c) => {
      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: 'Invalid JSON body' }, 400);
      }
      if (!isRecord(body) || typeof body.walletAddress !== 'string') {
        return c.json({ error: 'walletAddress is required' }, 400);
      }
      const walletAddress = body.walletAddress;
      const publicKey = decodeWalletAddress(walletAddress);
      if (!publicKey) return c.json({ error: 'walletAddress must be a canonical Solana public key' }, 400);
      if (await rateLimitExceeded('challenge', `challenge:wallet:${walletAddress}`)) {
        c.header('Retry-After', '60');
        return c.json({ error: 'Too many sign-in requests' }, 429);
      }

      const challengeId = randomUUID();
      const browserSecret = randomBytes(32).toString('base64url');
      const now = new Date();
      const expires = new Date(now.getTime() + CHALLENGE_COOKIE_SECONDS * 1000);
      const input: SolanaSignInInput = {
        domain: new URL(origin).host,
        uri: origin,
        address: walletAddress,
        statement: 'Sign in to Pango. This does not authorize a transaction.',
        version: '1',
        chainId,
        nonce: randomBytes(16).toString('hex'),
        issuedAt: now.toISOString(),
        expirationTime: expires.toISOString(),
      };
      await pool.query(
        'INSERT INTO auth_challenges (id,browser_hash,input,expires_at) VALUES ($1,$2,$3,$4)',
        [challengeId, sha256Hex(Buffer.from(browserSecret, 'base64url')), input, expires],
      );
      setCookie(c, challengeCookieName, browserSecret, { ...cookieOptions, maxAge: CHALLENGE_COOKIE_SECONDS });
      return c.json({ challengeId, input });
    });

    app.post('/api/auth/verify', requireOrigin, requireJson, jsonBodyLimit, async (c) => {
      const challengeSecret = decodeCookieSecret(getCookie(c, challengeCookieName));
      const priorSessionSecret = decodeCookieSecret(getCookie(c, sessionCookieName));
      if (!challengeSecret) return c.json({ error: GENERIC_VERIFY_ERROR }, 401);
      const challengeHash = sha256Hex(challengeSecret);

      let body: unknown;
      try {
        body = await c.req.json();
      } catch {
        return c.json({ error: 'Invalid JSON body' }, 400);
      }
      if (!isRecord(body)) return c.json({ error: 'JSON object body is required' }, 400);
      if (typeof body.challengeId !== 'string' || !UUID_PATTERN.test(body.challengeId)) {
        return c.json({ error: 'challengeId must be a UUID' }, 400);
      }
      if (typeof body.walletAddress !== 'string') {
        return c.json({ error: 'walletAddress is required' }, 400);
      }
      const walletAddress = body.walletAddress;
      const publicKey = decodeWalletAddress(walletAddress);
      if (!publicKey) return c.json({ error: 'walletAddress must be a canonical Solana public key' }, 400);
      const signedMessage = decodeBase64(body.signedMessage, 1024);
      if (!signedMessage) return c.json({ error: 'signedMessage must be canonical base64 up to 1024 bytes' }, 400);
      const signature = decodeBase64(body.signature, 64);
      if (!signature || signature.length !== 64) {
        return c.json({ error: 'signature must be canonical base64 for 64 bytes' }, 400);
      }
      if (await rateLimitExceeded('verify', `verify:attempt:${challengeHash}`)) {
        c.header('Retry-After', '60');
        return c.json({ error: 'Too many sign-in attempts' }, 429);
      }

      const challenge = await pool.query<ChallengeRow>(
        `SELECT input FROM auth_challenges
         WHERE id=$1 AND browser_hash=$2 AND consumed_at IS NULL AND expires_at>clock_timestamp()`,
        [body.challengeId, challengeHash],
      );
      if (challenge.rowCount !== 1) return c.json({ error: GENERIC_VERIFY_ERROR }, 401);
      const input = challenge.rows[0].input;
      if (walletAddress !== input.address) return c.json({ error: GENERIC_VERIFY_ERROR }, 401);

      const output: SolanaSignInOutput = {
        account: {
          address: walletAddress,
          publicKey,
          chains: [],
          features: [],
        },
        signedMessage,
        signature,
      };
      let valid: boolean;
      try {
        valid = verifySignIn(input, output);
      } catch {
        valid = false;
      }
      if (!valid) return c.json({ error: GENERIC_VERIFY_ERROR }, 401);

      const sessionSecret = randomBytes(32).toString('base64url');
      const sessionHash = sha256Hex(Buffer.from(sessionSecret, 'base64url'));
      const client = await pool.connect();
      let user: AuthUser;
      try {
        await client.query('BEGIN');
        const consumed = await client.query(
          `UPDATE auth_challenges
           SET consumed_at=clock_timestamp()
           WHERE id=$1 AND browser_hash=$2 AND consumed_at IS NULL AND expires_at>clock_timestamp()
           RETURNING id`,
          [body.challengeId, challengeHash],
        );
        if (consumed.rowCount !== 1) {
          await client.query('ROLLBACK');
          return c.json({ error: GENERIC_VERIFY_ERROR }, 401);
        }
        const users = await client.query<UserRow>(
          `INSERT INTO users (id,wallet_address) VALUES ($1,$2)
           ON CONFLICT (wallet_address)
           DO UPDATE SET last_login_at=clock_timestamp()
           RETURNING id,wallet_address,created_at,last_login_at`,
          [randomUUID(), walletAddress],
        );
        if (priorSessionSecret) {
          await client.query(
            'UPDATE auth_sessions SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL',
            [sha256Hex(priorSessionSecret)],
          );
        }
        await client.query(
          "INSERT INTO auth_sessions (token_hash,user_id,expires_at) VALUES ($1,$2,now()+interval '7 days')",
          [sessionHash, users.rows[0].id],
        );
        await client.query('COMMIT');
        user = toAuthUser(users.rows[0]);
      } catch (error) {
        await rollback(client);
        throw error;
      } finally {
        client.release();
      }

      setCookie(c, sessionCookieName, sessionSecret, { ...cookieOptions, maxAge: SESSION_COOKIE_SECONDS });
      deleteCookie(c, challengeCookieName, cookieOptions);
      return c.json({ user });
    });

    app.get('/api/auth/me', async (c) => {
      const sessionSecret = decodeCookieSecret(getCookie(c, sessionCookieName));
      if (!sessionSecret) return c.json({ error: 'Not authenticated' }, 401);
      const result = await pool.query<UserRow>(
        `SELECT u.id,u.wallet_address,u.created_at,u.last_login_at
         FROM auth_sessions s
         JOIN users u ON u.id=s.user_id
         WHERE s.token_hash=$1 AND s.revoked_at IS NULL AND s.expires_at>now()`,
        [sha256Hex(sessionSecret)],
      );
      if (result.rowCount !== 1) return c.json({ error: 'Not authenticated' }, 401);
      return c.json({ user: toAuthUser(result.rows[0]) });
    });

    app.post('/api/auth/logout', requireOrigin, async (c) => {
      const sessionSecret = decodeCookieSecret(getCookie(c, sessionCookieName));
      if (sessionSecret) {
        await pool.query(
          'UPDATE auth_sessions SET revoked_at=now() WHERE token_hash=$1 AND revoked_at IS NULL',
          [sha256Hex(sessionSecret)],
        );
      }
      deleteCookie(c, sessionCookieName, cookieOptions);
      deleteCookie(c, challengeCookieName, cookieOptions);
      return c.body(null, 204);
    });
  }

  app.notFound((c) => c.json({ error: 'Not found' }, 404));
  app.onError((error, c) => {
    if (error instanceof HTTPException) return c.json({ error: error.message }, error.status);
    console.error('Unexpected API error');
    return c.json({ error: 'Internal server error' }, 500);
  });
  return app;
}
