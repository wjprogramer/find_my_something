import { eq, sql } from 'drizzle-orm';
import type { Db } from '@/shared/db/client';
import { foundItems, sourceState } from '@/shared/db/schema';
import { BlockedError, type FoundItem, type SourceAdapter, type SourceId } from '@/sources/types';
import { activeTasks } from './gate';

const DATE_ONLY_SLACK = 24 * 3600_000;

export type SourceOutcome =
  | { sourceId: SourceId; result: 'ok'; fetched: number; kept: number }
  | { sourceId: SourceId; result: 'skipped-interval' }
  | { sourceId: SourceId; result: 'error' | 'blocked'; error: string };

export type CrawlReport = { skipped: 'no-active-tasks' } | { skipped?: undefined; activeTasks: number; sources: SourceOutcome[] };

export interface CrawlOptions {
  db: Db;
  adapters: SourceAdapter[];
  now?: Date;
  /** 忽略最短間隔（手動執行用） */
  force?: boolean;
  log?: (msg: string) => void;
}

export async function runCrawl({ db, adapters, now = new Date(), force = false, log = () => {} }: CrawlOptions): Promise<CrawlReport> {
  const active = activeTasks(db, now);
  if (active.length === 0) {
    log('沒有進行中的任務，結束。');
    return { skipped: 'no-active-tasks' };
  }

  // 往前多留 1 天：台鐵、YouBike 只有日期（記成當天 00:00），遺失當天的拾得物不能被濾掉
  const since = new Date(Math.min(...active.map((t) => t.lostFrom.getTime())) - DATE_ONLY_SLACK);
  const wanted = new Set(active.flatMap((t) => t.sourceIds));
  const outcomes: SourceOutcome[] = [];

  for (const adapter of adapters.filter((a) => wanted.has(a.id))) {
    const state = db.select().from(sourceState).where(eq(sourceState.sourceId, adapter.id)).get();
    // 有新任務需要更早的資料（since 早於已涵蓋範圍）時，不受最短間隔限制
    const needsBackfill = !state?.coveredFrom || since.getTime() < state.coveredFrom.getTime();
    const tooSoon = !!state?.lastRunAt && now.getTime() - state.lastRunAt.getTime() < adapter.minIntervalMinutes * 60_000;
    if (!force && tooSoon && !(needsBackfill && state?.status === 'ok')) {
      log(`略過 ${adapter.name}：距上次爬取未滿 ${adapter.minIntervalMinutes} 分鐘`);
      outcomes.push({ sourceId: adapter.id, result: 'skipped-interval' });
      continue;
    }

    log(`爬取 ${adapter.name}…`);
    try {
      const items = await adapter.fetchItems({
        now,
        since,
        lastSeenFoundAt: state?.lastSeenFoundAt ?? undefined,
        coveredFrom: state?.coveredFrom ?? undefined,
      });
      if (items.length === 0) throw new Error('解析結果為 0 筆，來源可能改版');

      const kept = items.filter((i) => !i.foundAt || i.foundAt.getTime() >= since.getTime());
      upsertItems(db, kept, now);

      const newest = Math.max(state?.lastSeenFoundAt?.getTime() ?? 0, ...items.map((i) => i.foundAt?.getTime() ?? 0));
      const coveredFrom = state?.coveredFrom && state.coveredFrom.getTime() < since.getTime() ? state.coveredFrom : since;
      saveState(db, adapter.id, {
        status: 'ok',
        lastRunAt: now,
        lastSuccessAt: now,
        lastError: null,
        lastItemCount: items.length,
        lastSeenFoundAt: newest ? new Date(newest) : null,
        coveredFrom,
      });
      log(`  ${adapter.name}：取得 ${items.length} 筆，保留 ${kept.length} 筆`);
      outcomes.push({ sourceId: adapter.id, result: 'ok', fetched: items.length, kept: kept.length });
    } catch (e) {
      const blocked = e instanceof BlockedError;
      const message = e instanceof Error ? e.message : String(e);
      saveState(db, adapter.id, { status: blocked ? 'blocked' : 'error', lastRunAt: now, lastError: message });
      log(`  ${adapter.name} ${blocked ? '被擋下，請手動查詢 ' + adapter.manualUrl : '失敗'}：${message}`);
      outcomes.push({ sourceId: adapter.id, result: blocked ? 'blocked' : 'error', error: message });
    }
  }
  return { activeTasks: active.length, sources: outcomes };
}

function saveState(db: Db, sourceId: SourceId, values: Partial<typeof sourceState.$inferInsert>) {
  db.insert(sourceState)
    .values({ sourceId, ...values })
    .onConflictDoUpdate({ target: sourceState.sourceId, set: values })
    .run();
}

function upsertItems(db: Db, items: FoundItem[], now: Date) {
  db.transaction((tx) => {
    for (const i of items) {
      const row = {
        id: `${i.sourceId}:${i.externalId}`,
        sourceId: i.sourceId,
        externalId: i.externalId,
        title: i.title,
        description: i.description ?? null,
        category: i.category ?? null,
        foundAt: i.foundAt ?? null,
        placeText: i.placeText ?? null,
        city: i.city ?? null,
        district: i.district ?? null,
        custodian: i.custodian ?? null,
        custodianPhone: i.custodianPhone ?? null,
        url: i.url ?? null,
        raw: i.raw,
        firstSeenAt: now,
        lastSeenAt: now,
      };
      // 衝突時更新內容，但保留 id 與 firstSeenAt
      const update: Partial<typeof row> = { ...row };
      delete update.id;
      delete update.firstSeenAt;
      tx.insert(foundItems)
        .values(row)
        .onConflictDoUpdate({ target: foundItems.id, set: { ...update, lastSeenAt: sql`excluded.last_seen_at` } })
        .run();
    }
  });
}
