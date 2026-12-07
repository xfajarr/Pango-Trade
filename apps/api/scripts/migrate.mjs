import { readFileSync } from 'node:fs';
import pg from 'pg';

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) throw new Error('DATABASE_URL is required');

const sql = readFileSync(new URL('../migrations/0001_auth.sql', import.meta.url), 'utf8');
const pool = new pg.Pool({ connectionString: databaseUrl });
try {
  await pool.query(sql);
} finally {
  await pool.end();
}
