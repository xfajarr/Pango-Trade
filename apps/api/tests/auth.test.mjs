import assert from 'node:assert/strict';
import { generateKeyPairSync, randomBytes, sign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { after, before, test } from 'node:test';
import bs58 from 'bs58';
import pg from 'pg';
import { eq } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createSignInMessage } from '@solana/wallet-standard-util';
import { createApp } from '../dist/app.js';
import { createDb } from '../dist/db/client.js';
import { users as usersTable } from '../dist/db/schema.js';

const ORIGIN = 'http://localhost:3000';
const TEST_DATABASE_URL = process.env.TEST_DATABASE_URL;
if (!TEST_DATABASE_URL) throw new Error('TEST_DATABASE_URL is required');

const MIGRATIONS_FOLDER = fileURLToPath(new URL('../drizzle/', import.meta.url));
const schema = `auth_test_${randomBytes(8).toString('hex')}`;
const admin = new pg.Pool({ connectionString: TEST_DATABASE_URL });
const pool = new pg.Pool({ connectionString: TEST_DATABASE_URL, options: `-c search_path=${schema}` });
const db = createDb(pool);
const app = createApp({ db, origin: ORIGIN, chainId: 'solana:devnet' });

async function migrateSchema(name) {
  const local = new pg.Pool({ connectionString: TEST_DATABASE_URL, options: `-c search_path=${name}` });
  try {
    await admin.query(`CREATE SCHEMA IF NOT EXISTS ${name}`);
    await migrate(createDb(local), { migrationsFolder: MIGRATIONS_FOLDER, migrationsSchema: name });
  } finally {
    await local.end();
  }
}

before(async () => {
  await migrateSchema(schema);
});

after(async () => {
  // Leaves the randomly named schema behind in the disposable test database.
  await Promise.all([pool.end(), admin.end()]);
});

function walletFixture() {
  const { publicKey, privateKey } = generateKeyPairSync('ed25519');
  const publicKeyBytes = publicKey.export({ format: 'der', type: 'spki' }).subarray(-32);
  return { privateKey, walletAddress: bs58.encode(publicKeyBytes) };
}

async function request(path, { method = 'POST', body, cookie, origin = ORIGIN, contentType = 'application/json' } = {}) {
  const headers = {};
  if (origin !== null) headers.Origin = origin;
  if (contentType && method === 'POST') headers['Content-Type'] = contentType;
  if (cookie) headers.Cookie = cookie;
  return app.request(`http://localhost${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function cookieValue(response, name) {
  const cookie = response.headers.getSetCookie().find((value) => value.startsWith(`${name}=`));
  assert.ok(cookie, `${name} cookie is present`);
  return cookie.split(';', 1)[0];
}

async function challenge(walletAddress, options = {}) {
  const response = await request('/api/auth/challenge', { body: { walletAddress }, ...options });
  return { response, body: await response.json() };
}

function signedProof(input, privateKey) {
  const signedMessage = createSignInMessage(input);
  return {
    signedMessage: Buffer.from(signedMessage).toString('base64'),
    signature: sign(null, signedMessage, privateKey).toString('base64'),
  };
}

async function signIn(fixture, { extraCookies = [] } = {}) {
  const issued = await challenge(fixture.walletAddress);
  assert.equal(issued.response.status, 200);
  const challengeCookie = cookieValue(issued.response, 'pango_challenge');
  const proof = signedProof(issued.body.input, fixture.privateKey);
  const response = await request('/api/auth/verify', {
    body: { challengeId: issued.body.challengeId, walletAddress: fixture.walletAddress, ...proof },
    cookie: [challengeCookie, ...extraCookies].join('; '),
  });
  return { response, body: await response.json(), challengeCookie };
}

test('happy auth creates a user, session, /me, second login revokes old session, and logout invalidates', async () => {
  const fixture = walletFixture();
  const issued = await challenge(fixture.walletAddress);
  assert.equal(issued.response.status, 200);
  assert.equal(issued.response.headers.get('cache-control'), 'no-store');
  assert.equal(issued.body.input.address, fixture.walletAddress);
  assert.equal(issued.body.input.domain, 'localhost:3000');
  assert.equal(issued.body.input.uri, ORIGIN);
  assert.equal(issued.body.input.chainId, 'solana:devnet');
  const challengeSetCookie = issued.response.headers.getSetCookie().find((value) => value.startsWith('pango_challenge='));
  assert.match(challengeSetCookie, /HttpOnly/);
  assert.match(challengeSetCookie, /SameSite=Lax/);
  assert.match(challengeSetCookie, /Path=\//);
  assert.match(challengeSetCookie, /Max-Age=300/);
  assert.doesNotMatch(challengeSetCookie, /Domain=/);
  assert.doesNotMatch(challengeSetCookie, /Secure/);

  const challengeCookie = cookieValue(issued.response, 'pango_challenge');
  const proof = signedProof(issued.body.input, fixture.privateKey);
  const verified = await request('/api/auth/verify', {
    body: { challengeId: issued.body.challengeId, walletAddress: fixture.walletAddress, ...proof },
    cookie: challengeCookie,
  });
  assert.equal(verified.status, 200);
  const firstBody = await verified.json();
  assert.ok(firstBody.user.id);
  assert.equal(firstBody.user.walletAddress, fixture.walletAddress);
  assert.ok(Date.parse(firstBody.user.createdAt));
  assert.ok(Date.parse(firstBody.user.lastLoginAt));
  const sessionSetCookie = verified.headers.getSetCookie().find((value) => value.startsWith('pango_session='));
  assert.match(sessionSetCookie, /HttpOnly/);
  assert.match(sessionSetCookie, /Max-Age=604800/);
  assert.doesNotMatch(sessionSetCookie, /Domain=/);
  const firstSession = cookieValue(verified, 'pango_session');

  const dbUser = await pool.query('SELECT id FROM users WHERE wallet_address=$1', [fixture.walletAddress]);
  assert.equal(dbUser.rowCount, 1);
  assert.equal(dbUser.rows[0].id, firstBody.user.id);

  const me = await request('/api/auth/me', { method: 'GET', cookie: firstSession, origin: null });
  assert.equal(me.status, 200);
  assert.deepEqual(await me.json(), { user: firstBody.user });

  const second = await signIn(fixture, { extraCookies: [firstSession] });
  assert.equal(second.response.status, 200);
  assert.equal(second.body.user.id, firstBody.user.id);
  const secondSession = cookieValue(second.response, 'pango_session');
  const oldMe = await request('/api/auth/me', { method: 'GET', cookie: firstSession, origin: null });
  assert.equal(oldMe.status, 401);
  const newMe = await request('/api/auth/me', { method: 'GET', cookie: secondSession, origin: null });
  assert.equal(newMe.status, 200);

  const logout = await request('/api/auth/logout', { cookie: secondSession, contentType: null });
  assert.equal(logout.status, 204);
  const loggedOut = await request('/api/auth/me', { method: 'GET', cookie: secondSession, origin: null });
  assert.equal(loggedOut.status, 401);
});

test('parallel replay returns exactly one success and one generic 401 with one session', async () => {
  const fixture = walletFixture();
  const issued = await challenge(fixture.walletAddress);
  const challengeCookie = cookieValue(issued.response, 'pango_challenge');
  const proof = signedProof(issued.body.input, fixture.privateKey);
  const body = { challengeId: issued.body.challengeId, walletAddress: fixture.walletAddress, ...proof };
  const [a, b] = await Promise.all([
    request('/api/auth/verify', { body, cookie: challengeCookie }),
    request('/api/auth/verify', { body, cookie: challengeCookie }),
  ]);
  assert.deepEqual([a.status, b.status].sort(), [200, 401]);
  const failed = a.status === 401 ? a : b;
  assert.equal((await failed.json()).error, 'Invalid or expired sign-in request');
  const users = await pool.query('SELECT id FROM users WHERE wallet_address=$1', [fixture.walletAddress]);
  assert.equal(users.rowCount, 1);
  const owned = await pool.query('SELECT token_hash FROM auth_sessions WHERE user_id=$1', [users.rows[0].id]);
  assert.equal(owned.rowCount, 1);
});

test('origin, content type, browser cookie, malformed and wrong proof denials', async () => {
  const fixture = walletFixture();
  assert.equal((await request('/api/auth/challenge', { body: { walletAddress: fixture.walletAddress }, origin: null })).status, 403);
  assert.equal((await request('/api/auth/challenge', { body: { walletAddress: fixture.walletAddress }, origin: 'https://evil.example' })).status, 403);
  assert.equal((await request('/api/auth/challenge', { body: { walletAddress: fixture.walletAddress }, contentType: 'text/plain' })).status, 415);
  assert.equal((await challenge('0')).response.status, 400);

  const issued = await challenge(fixture.walletAddress);
  const proof = signedProof(issued.body.input, fixture.privateKey);
  const verifyBody = { challengeId: issued.body.challengeId, walletAddress: fixture.walletAddress, ...proof };
  const noCookie = await request('/api/auth/verify', { body: verifyBody });
  assert.equal(noCookie.status, 401);
  assert.equal(noCookie.headers.get('cache-control'), 'no-store');
  assert.equal((await noCookie.json()).error, 'Invalid or expired sign-in request');
  const wrongCookie = `pango_challenge=${randomBytes(32).toString('base64url')}`;
  assert.equal((await request('/api/auth/verify', { body: verifyBody, cookie: wrongCookie })).status, 401);
  assert.equal((await request('/api/auth/verify', { body: { ...verifyBody, signedMessage: '!!!!' }, cookie: cookieValue(issued.response, 'pango_challenge') })).status, 400);

  const domainIssued = await challenge(fixture.walletAddress);
  const domainProof = signedProof({ ...domainIssued.body.input, domain: 'evil.example' }, fixture.privateKey);
  assert.equal((await request('/api/auth/verify', {
    body: { challengeId: domainIssued.body.challengeId, walletAddress: fixture.walletAddress, ...domainProof },
    cookie: cookieValue(domainIssued.response, 'pango_challenge'),
  })).status, 401);

  const other = walletFixture();
  const wrongSignerIssued = await challenge(fixture.walletAddress);
  const wrongSignature = signedProof(wrongSignerIssued.body.input, other.privateKey);
  assert.equal((await request('/api/auth/verify', {
    body: { challengeId: wrongSignerIssued.body.challengeId, walletAddress: fixture.walletAddress, ...wrongSignature },
    cookie: cookieValue(wrongSignerIssued.response, 'pango_challenge'),
  })).status, 401);

  const claimedIssued = await challenge(fixture.walletAddress);
  const claimedProof = signedProof(claimedIssued.body.input, fixture.privateKey);
  assert.equal((await request('/api/auth/verify', {
    body: { challengeId: claimedIssued.body.challengeId, walletAddress: other.walletAddress, ...claimedProof },
    cookie: cookieValue(claimedIssued.response, 'pango_challenge'),
  })).status, 401);
});

test('mismatched signed fields are denied without consuming the challenge', async () => {
  const fixture = walletFixture();
  const issued = await challenge(fixture.walletAddress);
  assert.equal(issued.response.status, 200);
  const challengeCookie = cookieValue(issued.response, 'pango_challenge');
  const changes = [
    { uri: 'https://example.com' },
    { chainId: 'solana:mainnet' },
    { nonce: 'deadbeefdeadbeefdeadbeefdeadbeef' },
    { issuedAt: '2000-01-01T00:00:00.000Z' },
    { expirationTime: '2000-01-01T00:00:00.000Z' },
    { notBefore: '2100-01-01T00:00:00.000Z' },
  ];
  for (const change of changes) {
    const proof = signedProof({ ...issued.body.input, ...change }, fixture.privateKey);
    const response = await request('/api/auth/verify', {
      body: { challengeId: issued.body.challengeId, walletAddress: fixture.walletAddress, ...proof },
      cookie: challengeCookie,
    });
    assert.equal(response.status, 401, JSON.stringify(change));
  }
  const valid = await request('/api/auth/verify', {
    body: { challengeId: issued.body.challengeId, walletAddress: fixture.walletAddress, ...signedProof(issued.body.input, fixture.privateKey) },
    cookie: challengeCookie,
  });
  assert.equal(valid.status, 200);
});

test('expired session is denied', async () => {
  const { response, body } = await signIn(walletFixture());
  assert.equal(response.status, 200);
  const cookie = cookieValue(response, 'pango_session');
  await pool.query("UPDATE auth_sessions SET expires_at = now() - interval '1 minute' WHERE user_id=$1", [body.user.id]);
  assert.equal((await request('/api/auth/me', { method: 'GET', cookie, origin: null })).status, 401);
});

test('expired challenge is denied', async () => {
  const fixture = walletFixture();
  const issued = await challenge(fixture.walletAddress);
  await pool.query("UPDATE auth_challenges SET expires_at = now()-interval '1 minute' WHERE id=$1", [issued.body.challengeId]);
  const proof = signedProof(issued.body.input, fixture.privateKey);
  const response = await request('/api/auth/verify', {
    body: { challengeId: issued.body.challengeId, walletAddress: fixture.walletAddress, ...proof },
    cookie: cookieValue(issued.response, 'pango_challenge'),
  });
  assert.equal(response.status, 401);
  assert.equal((await response.json()).error, 'Invalid or expired sign-in request');
});

test('challenge rate limit returns 429 and Retry-After', async () => {
  const fixture = walletFixture();
  let denied;
  for (let index = 0; index < 21; index += 1) {
    const result = await challenge(fixture.walletAddress);
    if (result.response.status === 429) {
      denied = result;
      break;
    }
  }
  assert.ok(denied);
  assert.equal(denied.response.headers.get('retry-after'), '60');
  assert.equal(denied.body.error, 'Too many sign-in requests');
});

test('https origin uses secure __Host cookie names', async () => {
  const httpsOrigin = 'https://pangotrade.xyz';
  const httpsApp = createApp({ db, origin: httpsOrigin, chainId: 'solana:devnet' });
  const fixture = walletFixture();
  const post = async (path, { body, cookie } = {}) =>
    httpsApp.request(`http://localhost${path}`, {
      method: 'POST',
      headers: { Origin: httpsOrigin, 'Content-Type': 'application/json', ...(cookie ? { Cookie: cookie } : {}) },
      body: JSON.stringify(body),
    });

  const issued = await post('/api/auth/challenge', { body: { walletAddress: fixture.walletAddress } });
  assert.equal(issued.status, 200);
  assert.equal(issued.headers.get('cache-control'), 'no-store');
  const issuedBody = await issued.json();
  const challengeSetCookie = issued.headers.getSetCookie().find((value) => value.startsWith('__Host-pango_challenge='));
  assert.ok(challengeSetCookie);
  assert.match(challengeSetCookie, /Secure/);
  assert.match(challengeSetCookie, /HttpOnly/);
  assert.match(challengeSetCookie, /Path=\//);
  assert.doesNotMatch(challengeSetCookie, /Domain=/);
  const challengeCookie = challengeSetCookie.split(';', 1)[0];

  const proof = signedProof(issuedBody.input, fixture.privateKey);
  const verified = await post('/api/auth/verify', {
    body: { challengeId: issuedBody.challengeId, walletAddress: fixture.walletAddress, ...proof },
    cookie: challengeCookie,
  });
  assert.equal(verified.status, 200);
  assert.equal(verified.headers.get('cache-control'), 'no-store');
  const sessionSetCookie = verified.headers.getSetCookie().find((value) => value.startsWith('__Host-pango_session='));
  assert.ok(sessionSetCookie);
  assert.match(sessionSetCookie, /Secure/);
  assert.match(sessionSetCookie, /HttpOnly/);
  assert.match(sessionSetCookie, /Path=\//);
  assert.doesNotMatch(sessionSetCookie, /Domain=/);
});

test('baseline migration applies on a fresh schema and rerun is a no-op', async () => {
  const fresh = `mig_fresh_${randomBytes(6).toString('hex')}`;
  await migrateSchema(fresh);
  const tables = await admin.query(
    `SELECT table_name FROM information_schema.tables WHERE table_schema=$1`,
    [fresh],
  );
  assert.deepEqual(
    tables.rows.map((row) => row.table_name).sort(),
    ['__drizzle_migrations', 'auth_challenges', 'auth_rate_limits', 'auth_sessions', 'users'],
  );
  const journal = await admin.query(`SELECT count(*)::int AS n FROM ${fresh}.__drizzle_migrations`);
  assert.equal(journal.rows[0].n, 1);
  await migrateSchema(fresh);
  const journalAfter = await admin.query(`SELECT count(*)::int AS n FROM ${fresh}.__drizzle_migrations`);
  assert.equal(journalAfter.rows[0].n, 1);
});

test('baseline adopts the exact legacy schema and keeps existing rows', async () => {
  const legacy = `mig_legacy_${randomBytes(6).toString('hex')}`;
  const local = new pg.Pool({ connectionString: TEST_DATABASE_URL, options: `-c search_path=${legacy}` });
  try {
    await admin.query(`CREATE SCHEMA ${legacy}`);
    await local.query(readFileSync(new URL('./fixtures/0001_auth.sql', import.meta.url), 'utf8'));
    const seeded = await local.query(
      "INSERT INTO users (id,wallet_address) VALUES (gen_random_uuid(),'LegacyWallet11111111111111111111111111111111') RETURNING id",
    );

    await migrate(createDb(local), { migrationsFolder: MIGRATIONS_FOLDER, migrationsSchema: legacy });

    const kept = await local.query('SELECT id FROM users WHERE wallet_address=$1', ['LegacyWallet11111111111111111111111111111111']);
    assert.equal(kept.rowCount, 1);
    assert.equal(kept.rows[0].id, seeded.rows[0].id);

    const collation = await local.query(
      `SELECT collation_name FROM information_schema.columns
       WHERE table_schema=$1 AND table_name='users' AND column_name='wallet_address'`,
      [legacy],
    );
    assert.equal(collation.rows[0].collation_name, 'C');

    const constraints = await local.query(
      `SELECT conname, contype FROM pg_constraint c
       JOIN pg_namespace n ON n.oid=c.connamespace
       WHERE n.nspname=$1 ORDER BY conname`,
      [legacy],
    );
    const byName = Object.fromEntries(constraints.rows.map((row) => [row.conname, row.contype]));
    assert.equal(byName.users_wallet_address_key, 'u');
    assert.equal(byName.auth_sessions_user_id_fkey, 'f');
    assert.equal(byName.auth_rate_limits_pkey, 'p');

    const indexes = await local.query(
      `SELECT indexname FROM pg_indexes WHERE schemaname=$1 ORDER BY indexname`,
      [legacy],
    );
    const names = indexes.rows.map((row) => row.indexname);
    for (const expected of ['auth_challenges_expiry_idx', 'auth_rate_limits_bucket_idx', 'auth_sessions_expiry_idx']) {
      assert.ok(names.includes(expected), `${expected} index exists`);
    }

    // Drizzle queries run against the adopted legacy schema and respect C collation.
    const legacyDb = createDb(local);
    const rows = await legacyDb.select().from(usersTable).where(eq(usersTable.walletAddress, 'LegacyWallet11111111111111111111111111111111'));
    assert.equal(rows.length, 1);
    const wrongCase = await legacyDb.select().from(usersTable).where(eq(usersTable.walletAddress, 'legacywallet11111111111111111111111111111111'));
    assert.equal(wrongCase.length, 0);
  } finally {
    await local.end();
  }
});

test('readiness reports database availability', async () => {
  const ready = await app.request('http://localhost/ready');
  assert.equal(ready.status, 200);
  assert.equal(ready.headers.get('cache-control'), 'no-store');
  assert.match(ready.headers.get('x-request-id') ?? '', /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  assert.deepEqual(await ready.json(), { status: 'ok' });

  const bare = createApp();
  const bareReady = await bare.request('http://localhost/ready');
  assert.equal(bareReady.status, 503);
  assert.deepEqual(await bareReady.json(), { status: 'unavailable' });

  const deadPool = new pg.Pool({ connectionString: 'postgres://127.0.0.1:1/pango', connectionTimeoutMillis: 500 });
  const deadApp = createApp({ db: createDb(deadPool), origin: ORIGIN, chainId: 'solana:devnet' });
  const deadReady = await deadApp.request('http://localhost/ready');
  assert.equal(deadReady.status, 503);
  assert.deepEqual(await deadReady.json(), { status: 'unavailable' });
  await deadPool.end();
});

test('unconfigured auth returns 503 while health stays available', async () => {
  const bare = createApp();
  assert.equal((await bare.request('http://localhost/health')).status, 200);
  const response = await bare.request('http://localhost/api/auth/me');
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, 'Authentication unavailable');
});
