import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import fs from 'node:fs';
import path from 'node:path';
import * as schema from './schema';

export type Db = BetterSQLite3Database<typeof schema>;

export const DATA_DIR = path.resolve(
  /* turbopackIgnore: true */ process.env.FMS_DATA_DIR ?? path.join(/* turbopackIgnore: true */ process.cwd(), 'data'),
);
export const DB_PATH = path.join(DATA_DIR, 'app.sqlite');
const MIGRATIONS_DIR = path.join(/* turbopackIgnore: true */ process.cwd(), 'drizzle');

/** 開啟 DB 並套用 migration。測試用 ':memory:'。 */
export function openDb(file: string = DB_PATH): Db {
  if (file !== ':memory:') fs.mkdirSync(path.dirname(file), { recursive: true });
  const sqlite = new Database(file);
  sqlite.pragma('journal_mode = WAL');
  sqlite.pragma('foreign_keys = ON');
  sqlite.pragma('busy_timeout = 5000');
  const db = drizzle(sqlite, { schema });
  migrate(db, { migrationsFolder: MIGRATIONS_DIR });
  return db;
}
