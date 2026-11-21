import { and, eq, lt, sql } from 'drizzle-orm';
import type { Db } from '@/shared/db/client';
import { tasks } from '@/shared/db/schema';

/** 把超過到期日的進行中任務標成 expired，回傳標記數。 */
export function expireTasks(db: Db, now: Date): number {
  const res = db
    .update(tasks)
    .set({ status: 'expired', endedAt: now, updatedAt: now })
    .where(and(eq(tasks.status, 'active'), lt(tasks.expiresAt, now)))
    .run();
  return res.changes;
}

/**
 * 閘門：先處理到期，再回傳進行中的任務。
 * 回傳空陣列時，呼叫端必須直接結束：不爬蟲、不啟動 Claude CLI。
 */
export function activeTasks(db: Db, now: Date) {
  expireTasks(db, now);
  return db.select().from(tasks).where(eq(tasks.status, 'active')).orderBy(sql`${tasks.id}`).all();
}
