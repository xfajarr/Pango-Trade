# Pango Engineering Rules

## Before Editing

- Read this file and the existing code in the feature you will change. For delegated work, pass these rules, exact paths, the agreed interfaces, and the required checks in the brief. Do not invent a different stack or contract to save time; report the blocker or tradeoff first.
- Keep one purpose per change. Do not mix frontend rewrites, backend refactors, and protocol changes unless the feature needs all three. Don't add dependencies or layers as scaffolding for hypothetical features.

## Backend Boundaries

- Group Hono routes by feature with `app.route()`. `src/app.ts` composes the app; `src/index.ts` owns process lifecycle. Neither is a home for feature logic or queries.
- Routes own HTTP, cookies, and input schemas. Validate external input once at the boundary. Keep signature verification and other domain helpers independent of Hono and Postgres. Put feature queries and transaction boundaries in that feature's store. Add a service only when it has meaningful behavior to own.
- Favor a straight success path with early returns for failures. Share repeated policy or parsing, not incidental similarity. Don't remove authorization, expiry, or other guards just to reduce branching. Comments explain invariants or non-obvious tradeoffs, not the next line.
- Drizzle with `pg` is the default for PostgreSQL. Keep table definitions, indexes, and constraints in the typed schema; commit reviewed SQL migrations and snapshots. Use parameterized SQL fragments for Postgres features that read more clearly in SQL. No schema edits from API startup or `drizzle-kit push` against a shared database.
- Wallet login does not prove a trade happened. User wallets sign user transactions; the contract defines settlement and balances. Only the chain-backed indexer may write verified on-chain activity. Don't log credentials, cookies, or signed login payloads.

## Before Handoff or Commit

- Review the whole diff, not just passing tests. Check file responsibilities, duplicate logic, accidental scope changes, and preservation of API and DB behavior. Check migrations on a fresh database and the previous schema when adoption is involved; never reset existing data to make a migration pass.
- Report exactly what changed, the checks actually run, what wasn't tested, and any runtime or migration steps another developer needs. SIWS changes must preserve one-time challenge consumption under concurrent verification.
- Commit meaningful changes separately using Conventional Commits. Do not add AI co-author trailers or commit `.claude/`, local credentials, or generated build output. Push only when requested.
