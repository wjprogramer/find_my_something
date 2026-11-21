import { sql } from 'drizzle-orm';
import { index, integer, primaryKey, real, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import type { SourceId } from '@/sources/types';

const now = sql`(unixepoch() * 1000)`;

export type TaskStatus = 'active' | 'found' | 'abandoned' | 'expired';

export interface TaskPlace {
  /** 使用者輸入的地點文字 */
  text: string;
  city?: string;
  district?: string;
}

/** 遺失任務 */
export const tasks = sqliteTable(
  'tasks',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    category: text('category'),
    /** 遺失時間區間：最早可能 ～ 最晚可能 */
    lostFrom: integer('lost_from', { mode: 'timestamp_ms' }).notNull(),
    lostTo: integer('lost_to', { mode: 'timestamp_ms' }),
    places: text('places', { mode: 'json' }).$type<TaskPlace[]>().notNull().default([]),
    sourceIds: text('source_ids', { mode: 'json' }).$type<SourceId[]>().notNull(),
    status: text('status').$type<TaskStatus>().notNull().default('active'),
    expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull(),
    /** 上次 Claude 判斷時間：只判斷這之後才第一次出現的拾得物 */
    lastJudgedAt: integer('last_judged_at', { mode: 'timestamp_ms' }),
    endedAt: integer('ended_at', { mode: 'timestamp_ms' }),
    createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().default(now),
    updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull().default(now),
  },
  (t) => [index('tasks_status_idx').on(t.status)],
);

/** 任務附的照片，檔案存在 data/photos/<taskId>/<file> */
export const taskPhotos = sqliteTable('task_photos', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  taskId: integer('task_id')
    .notNull()
    .references(() => tasks.id, { onDelete: 'cascade' }),
  file: text('file').notNull(),
  mime: text('mime').notNull(),
  createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull().default(now),
});

/** 爬到的拾得物，id = `${sourceId}:${externalId}` */
export const foundItems = sqliteTable(
  'found_items',
  {
    id: text('id').primaryKey(),
    sourceId: text('source_id').$type<SourceId>().notNull(),
    externalId: text('external_id').notNull(),
    title: text('title').notNull(),
    description: text('description'),
    category: text('category'),
    foundAt: integer('found_at', { mode: 'timestamp_ms' }),
    placeText: text('place_text'),
    city: text('city'),
    district: text('district'),
    custodian: text('custodian'),
    custodianPhone: text('custodian_phone'),
    url: text('url'),
    raw: text('raw', { mode: 'json' }),
    firstSeenAt: integer('first_seen_at', { mode: 'timestamp_ms' }).notNull(),
    lastSeenAt: integer('last_seen_at', { mode: 'timestamp_ms' }).notNull(),
  },
  (t) => [index('found_items_source_found_idx').on(t.sourceId, t.foundAt), index('found_items_first_seen_idx').on(t.firstSeenAt)],
);

export type SourceStatus = 'ok' | 'error' | 'blocked';

/** 每個來源的爬取狀態 */
export const sourceState = sqliteTable('source_state', {
  sourceId: text('source_id').$type<SourceId>().primaryKey(),
  status: text('status').$type<SourceStatus>(),
  lastRunAt: integer('last_run_at', { mode: 'timestamp_ms' }),
  lastSuccessAt: integer('last_success_at', { mode: 'timestamp_ms' }),
  lastError: text('last_error'),
  lastItemCount: integer('last_item_count'),
  /** 已爬到的最新拾獲時間 */
  lastSeenFoundAt: integer('last_seen_found_at', { mode: 'timestamp_ms' }),
  /** 已完整爬過的最早拾獲時間 */
  coveredFrom: integer('covered_from', { mode: 'timestamp_ms' }),
});

export type CandidateLevel = 'high' | 'medium' | 'low';
export type UserVerdict = 'yes' | 'no' | 'unsure';

/** 任務 × 拾得物 的比對結果 */
export const candidates = sqliteTable(
  'candidates',
  {
    taskId: integer('task_id')
      .notNull()
      .references(() => tasks.id, { onDelete: 'cascade' }),
    itemId: text('item_id')
      .notNull()
      .references(() => foundItems.id, { onDelete: 'cascade' }),
    ruleScore: real('rule_score'),
    llmScore: real('llm_score'),
    finalScore: real('final_score'),
    level: text('level').$type<CandidateLevel>(),
    reasons: text('reasons', { mode: 'json' }).$type<string[]>(),
    concerns: text('concerns', { mode: 'json' }).$type<string[]>(),
    userVerdict: text('user_verdict').$type<UserVerdict>(),
    judgedAt: integer('judged_at', { mode: 'timestamp_ms' }),
    notifiedAt: integer('notified_at', { mode: 'timestamp_ms' }),
  },
  (t) => [primaryKey({ columns: [t.taskId, t.itemId] })],
);

export type JobName = 'crawl' | 'judge';

/** 背景工作最後一次執行紀錄（排程判斷「該不該跑」用） */
export const jobRuns = sqliteTable('job_runs', {
  name: text('name').$type<JobName>().primaryKey(),
  lastRunAt: integer('last_run_at', { mode: 'timestamp_ms' }).notNull(),
  lastStatus: text('last_status').$type<'ok' | 'error' | 'skipped'>().notNull(),
  lastError: text('last_error'),
  lastDurationMs: integer('last_duration_ms'),
});
