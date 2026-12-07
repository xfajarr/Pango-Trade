import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { deleteCookie, getCookie, setCookie } from 'hono/cookie';
import { HTTPException } from 'hono/http-exception';
import type { Db } from '../db/client.js';
import { normalizeAuthChainId, normalizeAuthOrigin } from './config.js';
import { challengeBody, validateJson, verifyBody } from './input.js';
import {
  CHALLENGE_TTL_SECONDS,
  SESSION_TTL_SECONDS,
  createChallenge,
  hashCookieToken,
  isValidProof,
  newCookieToken,
} from './siws.js';
import { createAuthStore } from './store.js';

export type AuthConfig = {
  db: Db;
  origin: string;
  chainId: string;
};

const invalidProof = () => new HTTPException(401, { message: 'Invalid or expired sign-in request' });

function tooMany(c: Context, error: string) {
  c.header('Retry-After', '60');
  return c.json({ error }, 429);
}

export function createAuthRoutes(config: AuthConfig) {
  const origin = normalizeAuthOrigin(config.origin);
  const chainId = normalizeAuthChainId(config.chainId);
  const store = createAuthStore(config.db);
  const secureCookies = new URL(origin).protocol === 'https:';
  const sessionCookieName = secureCookies ? '__Host-pango_session' : 'pango_session';
  const challengeCookieName = secureCookies ? '__Host-pango_challenge' : 'pango_challenge';
  const cookieOptions = {
    httpOnly: true,
    sameSite: 'Lax' as const,
    path: '/',
    secure: secureCookies,
  };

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

  const jsonRequest = [requireOrigin, requireJson, jsonBodyLimit] as const;

  const routes = new Hono();

  routes.post('/challenge', ...jsonRequest, validateJson(challengeBody), async (c) => {
    const { walletAddress } = c.req.valid('json');
    if (!(await store.allowAttempt('challenge', walletAddress.address))) return tooMany(c, 'Too many sign-in requests');
    const challenge = createChallenge(walletAddress.address, origin, chainId);
    const browser = newCookieToken();
    await store.saveChallenge(challenge, browser.hash);
    setCookie(c, challengeCookieName, browser.value, { ...cookieOptions, maxAge: CHALLENGE_TTL_SECONDS });
    return c.json({ challengeId: challenge.id, input: challenge.input });
  });

  routes.post('/verify', ...jsonRequest, validateJson(verifyBody), async (c) => {
    const challengeHash = hashCookieToken(getCookie(c, challengeCookieName));
    if (!challengeHash) throw invalidProof();
    const body = c.req.valid('json');
    const proof = {
      challengeId: body.challengeId,
      walletAddress: body.walletAddress.address,
      publicKey: body.walletAddress.publicKey,
      signedMessage: body.signedMessage,
      signature: body.signature,
    };
    if (!(await store.allowAttempt('verify', challengeHash))) return tooMany(c, 'Too many sign-in attempts');
    const input = await store.findChallenge(proof.challengeId, challengeHash);
    if (!input || !isValidProof(input, proof)) throw invalidProof();
    const session = newCookieToken();
    const user = await store.startSession({
      challengeId: proof.challengeId,
      challengeHash,
      walletAddress: proof.walletAddress,
      sessionHash: session.hash,
      priorSessionHash: hashCookieToken(getCookie(c, sessionCookieName)),
    });
    if (!user) throw invalidProof();
    setCookie(c, sessionCookieName, session.value, { ...cookieOptions, maxAge: SESSION_TTL_SECONDS });
    deleteCookie(c, challengeCookieName, cookieOptions);
    return c.json({ user });
  });

  routes.get('/me', async (c) => {
    const tokenHash = hashCookieToken(getCookie(c, sessionCookieName));
    const user = tokenHash && (await store.findUser(tokenHash));
    return user ? c.json({ user }) : c.json({ error: 'Not authenticated' }, 401);
  });

  routes.post('/logout', requireOrigin, async (c) => {
    await store.revokeSession(hashCookieToken(getCookie(c, sessionCookieName)));
    deleteCookie(c, sessionCookieName, cookieOptions);
    deleteCookie(c, challengeCookieName, cookieOptions);
    return c.body(null, 204);
  });

  return routes;
}
