import { and, desc, eq, gte, inArray, isNotNull, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { SOURCE_IDS } from '@/sources/types';
import { DEFAULT_EXPIRES_DAYS, SCORE } from './config';
import type { Db } from './db/client';
import { candidates, foundItems, taskPhotos, tasks, type TaskPlace, type UserVerdict } from './db/schema';
import { parseAdminArea } from './taiwan';

const DAY = 24 * 3600_000;

/** `<input type="datetime-local">` 的值（2026-11-20T14:30）視為台灣時間 */
export function parseLocalDateTime(value: string): Date | undefined {
  const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})(?::\d{2})?$/.exec(value.trim());
  if (!m) return undefined;
  const d = new Date(`${m[1]}T${m[2]}:00+08:00`);
  return Number.isNaN(d.getTime()) ? undefined : d;
}

const localDateTime = z
  .string()
  .transform((v, ctx) => {
    const d = parseLocalDateTime(v);
    if (!d) ctx.addIssue({ code: 'custom', message: '時間格式不正確' });
    return d as Date;
  });

export const taskInputSchema = z
  .object({
    title: z.string().trim().min(1, '請填寫物品名稱').max(100, '物品名稱太長'),
    category: z.string().trim().max(30).optional().transform((v) => v || undefined),
    description: z.string().trim().max(2000, '描述太長').default(''),
    lostFrom: localDateTime,
    lostTo: z
      .string()
      .optional()
      .transform((v, ctx) => {
        if (!v) return undefined;
        const d = parseLocalDateTime(v);
        if (!d) ctx.addIssue({ code: 'custom', message: '時間格式不正確' });
        return d;
      }),
    /** 一行一個地點 */
    places: z
      .string()
      .default('')
      .transform((v) =>
        v
          .split('\n')
          .map((s) => s.trim())
          .filter(Boolean)
          .slice(0, 10),
      ),
    sourceIds: z.array(z.enum(SOURCE_IDS)).min(1, '至少選一個資料來源'),
    expiresInDays: z.coerce.number().int().min(1).max(180).default(DEFAULT_EXPIRES_DAYS),
  })
  .refine((v) => !v.lostTo || v.lostTo.getTime() >= v.lostFrom.getTime(), {
    message: '「最晚」不能早於「最早」',
    path: ['lostTo'],
  });

export type TaskInput = z.input<typeof taskInputSchema>;

/** input 會用 taskInputSchema 驗證（可直接傳表單原始值） */
export function createTask(db: Db, input: unknown, now = new Date()) {
  const v = taskInputSchema.parse(input);
  const places: TaskPlace[] = v.places.map((text) => ({ text, ...parseAdminArea(text) }));
  return db
    .insert(tasks)
    .values({
      title: v.title,
      category: v.category,
      description: v.description,
      lostFrom: v.lostFrom,
      lostTo: v.lostTo,
      places,
      sourceIds: v.sourceIds,
      expiresAt: new Date(now.getTime() + v.expiresInDays * DAY),
      createdAt: now,
      updatedAt: now,
    })
    .returning()
    .get();
}

export function endTask(db: Db, id: number, status: 'found' | 'abandoned', now = new Date()) {
  db.update(tasks)
    .set({ status, endedAt: now, updatedAt: now })
    .where(and(eq(tasks.id, id), eq(tasks.status, 'active')))
    .run();
}

/** 延長進行中任務：從「現在或原到期日較晚者」再加 days 天 */
export function extendTask(db: Db, id: number, days: number, now = new Date()) {
  const t = db.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!t || t.status !== 'active') return;
  const base = Math.max(now.getTime(), t.expiresAt.getTime());
  db.update(tasks)
    .set({ expiresAt: new Date(base + days * DAY), updatedAt: now })
    .where(eq(tasks.id, id))
    .run();
}

/** 使用者回饋；「是」代表找到了，任務直接結束 */
export function setVerdict(db: Db, taskId: number, itemId: string, verdict: UserVerdict, now = new Date()) {
  db.update(candidates)
    .set({ userVerdict: verdict })
    .where(and(eq(candidates.taskId, taskId), eq(candidates.itemId, itemId)))
    .run();
  if (verdict === 'yes') endTask(db, taskId, 'found', now);
}

/** 撤銷回饋（例如誤按「不是」） */
export function clearVerdict(db: Db, taskId: number, itemId: string) {
  db.update(candidates)
    .set({ userVerdict: null })
    .where(and(eq(candidates.taskId, taskId), eq(candidates.itemId, itemId)))
    .run();
}

export function listTasks(db: Db) {
  const rows = db.select().from(tasks).orderBy(desc(tasks.createdAt)).all();
  const counts = db
    .select({
      taskId: candidates.taskId,
      high: sql<number>`sum(case when ${candidates.finalScore} >= ${SCORE.notify} and ${candidates.userVerdict} is null then 1 else 0 end)`,
      open: sql<number>`sum(case when ${candidates.finalScore} >= ${SCORE.hide} and ${candidates.userVerdict} is null then 1 else 0 end)`,
    })
    .from(candidates)
    .groupBy(candidates.taskId)
    .all();
  const byId = new Map(counts.map((c) => [c.taskId, c]));
  return rows.map((t) => ({ ...t, highCount: byId.get(t.id)?.high ?? 0, openCount: byId.get(t.id)?.open ?? 0 }));
}

export function getTaskDetail(db: Db, id: number) {
  const task = db.select().from(tasks).where(eq(tasks.id, id)).get();
  if (!task) return undefined;
  const photos = db.select().from(taskPhotos).where(eq(taskPhotos.taskId, id)).all();
  const rows = db
    .select({ c: candidates, item: foundItems })
    .from(candidates)
    .innerJoin(foundItems, eq(candidates.itemId, foundItems.id))
    .where(
      and(eq(candidates.taskId, id), or(gte(candidates.finalScore, SCORE.hide), isNotNull(candidates.userVerdict))),
    )
    .orderBy(desc(candidates.finalScore))
    .all();
  return { task, photos, candidates: rows };
}

export function addPhotos(db: Db, taskId: number, files: { file: string; mime: string }[]) {
  if (files.length === 0) return;
  db.insert(taskPhotos)
    .values(files.map((f) => ({ taskId, ...f })))
    .run();
}

export function tasksByIds(db: Db, ids: number[]) {
  return ids.length ? db.select().from(tasks).where(inArray(tasks.id, ids)).all() : [];
}
