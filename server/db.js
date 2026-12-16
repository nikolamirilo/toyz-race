// Toyz Race — database: the PostgreSQL connection and the migration runner (docs/DATABASE.md).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import postgres from 'postgres';

const MIGRATIONS_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'migrations');
// Any fixed number: it only has to be the same in every process, so two starting at once do not both migrate.
const MIGRATION_LOCK = 70692001;

/**
 * Open the connection pool. Nothing connects until the first query.
 * @param {string} url postgres://user:password@host:5432/database
 * @param {Record<string, any>} [opts] passed on to postgres.js
 */
export function connect(url, opts = {}) {
  return postgres(url, {
    max: 5,
    idle_timeout: 30,
    connect_timeout: 10,
    onnotice: () => {},
    ...opts,
  });
}

/**
 * Apply every numbered .sql file in server/migrations/ that this database has not run yet, in name order, and note
 * it in `schema_migrations`. One transaction: either all of them are in, or none.
 * To change the schema later, add a new file with the next number. Never edit a file that has already shipped.
 * @param {import('postgres').Sql} sql
 * @param {{ dir?: string }} [opts]
 * @returns {Promise<string[]>} the files applied by this call
 */
export async function migrate(sql, { dir = MIGRATIONS_DIR } = {}) {
  const files = fs.readdirSync(dir).filter((f) => /^\d+[\w.-]*\.sql$/.test(f)).sort();
  /** @type {string[]} */
  const applied = [];
  await sql.begin(async (tx) => {
    await tx`select pg_advisory_xact_lock(${MIGRATION_LOCK}::bigint)`;
    await tx`create table if not exists schema_migrations (name text primary key, applied_at timestamptz not null default now())`;
    const done = new Set((await tx`select name from schema_migrations`).map((r) => r.name));
    for (const f of files) {
      if (done.has(f)) continue;
      await tx.unsafe(fs.readFileSync(path.join(dir, f), 'utf8'));
      await tx`insert into schema_migrations (name) values (${f})`;
      applied.push(f);
    }
  });
  return applied;
}
