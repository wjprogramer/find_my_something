import { openDb, type Db } from './client';

// Next.js 開發模式會重複載入模組，把連線放在 globalThis 避免開很多個。
const g = globalThis as unknown as { __fmsDb?: Db };

export function getDb(): Db {
  g.__fmsDb ??= openDb();
  return g.__fmsDb;
}
