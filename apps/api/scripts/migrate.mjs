import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const pool = new pg.Pool({ connectionString: databaseUrl });
try {
  await migrate(drizzle(pool), { migrationsFolder: fileURLToPath(new URL('../drizzle/', import.meta.url)) });
} finally {
  await pool.end();
}
