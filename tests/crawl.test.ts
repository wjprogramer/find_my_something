import { beforeEach, describe, expect, it, vi } from 'vitest';
import { openDb, type Db } from '@/shared/db/client';
import { foundItems, sourceState, tasks } from '@/shared/db/schema';
import { BlockedError, type FoundItem, type SourceAdapter, type SourceId } from '@/sources/types';
import { runCrawl } from '@/worker/crawl';

const NOW = new Date('2026-11-21T12:00:00+08:00');
const DAY = 24 * 3600_000;

function fakeAdapter(id: SourceId, items: () => FoundItem[] | Promise<FoundItem[]>): SourceAdapter & { calls: number } {
  const a = {
    id,
    name: id,
    minIntervalMinutes: 60,
    manualUrl: `https://example.com/${id}`,
    calls: 0,
    async fetchItems() {
      a.calls++;
      return items();
    },
  };
  return a;
}

const item = (sourceId: SourceId, externalId: string, foundAt: Date): FoundItem => ({
  sourceId,
  externalId,
  title: `物品 ${externalId}`,
  foundAt,
  raw: {},
});

function addTask(db: Db, overrides: Partial<typeof tasks.$inferInsert> = {}) {
  return db
    .insert(tasks)
    .values({
      title: '測試任務',
      lostFrom: new Date(NOW.getTime() - 3 * DAY),
      sourceIds: ['police', 'youbike'],
      expiresAt: new Date(NOW.getTime() + 30 * DAY),
      ...overrides,
    })
    .returning()
    .get();
}

describe('runCrawl 閘門', () => {
  let db: Db;
  beforeEach(() => {
    db = openDb(':memory:');
  });

  it('沒有任務：不呼叫任何來源', async () => {
    const police = fakeAdapter('police', () => []);
    const report = await runCrawl({ db, adapters: [police], now: NOW });
    expect(report).toEqual({ skipped: 'no-active-tasks' });
    expect(police.calls).toBe(0);
  });

  it('任務都已結束：不呼叫任何來源', async () => {
    addTask(db, { status: 'found', endedAt: NOW });
    addTask(db, { status: 'abandoned', endedAt: NOW });
    const police = fakeAdapter('police', () => []);
    expect(await runCrawl({ db, adapters: [police], now: NOW })).toEqual({ skipped: 'no-active-tasks' });
    expect(police.calls).toBe(0);
  });

  it('過期的任務會被標成 expired，且不爬', async () => {
    const t = addTask(db, { expiresAt: new Date(NOW.getTime() - 1) });
    const police = fakeAdapter('police', () => []);
    expect(await runCrawl({ db, adapters: [police], now: NOW })).toEqual({ skipped: 'no-active-tasks' });
    expect(police.calls).toBe(0);
    expect(db.select().from(tasks).get()).toMatchObject({ id: t.id, status: 'expired' });
  });

  it('只爬進行中任務勾選的來源，並過濾早於遺失時間的資料', async () => {
    addTask(db, { sourceIds: ['police'] });
    const police = fakeAdapter('police', () => [
      item('police', 'new', new Date(NOW.getTime() - DAY)),
      item('police', 'old', new Date(NOW.getTime() - 10 * DAY)),
    ]);
    const tra = fakeAdapter('tra', () => []);
    const report = await runCrawl({ db, adapters: [police, tra], now: NOW });
    expect(police.calls).toBe(1);
    expect(tra.calls).toBe(0);
    expect(report).toMatchObject({ sources: [{ sourceId: 'police', result: 'ok', fetched: 2, kept: 1 }] });
    expect(db.select().from(foundItems).all().map((r) => r.id)).toEqual(['police:new']);
  });

  it('只有日期的拾得物（當天 00:00）在遺失當天晚上遺失時也會保留', async () => {
    addTask(db, { sourceIds: ['tra'], lostFrom: new Date('2026-11-18T17:00:00+08:00') });
    const tra = fakeAdapter('tra', () => [item('tra', 'same-day', new Date('2026-11-18T00:00:00+08:00'))]);
    await runCrawl({ db, adapters: [tra], now: NOW });
    expect(db.select().from(foundItems).all().map((r) => r.id)).toEqual(['tra:same-day']);
  });

  it('未到最短間隔就跳過；--force 可忽略', async () => {
    addTask(db, { sourceIds: ['police'] });
    const police = fakeAdapter('police', () => [item('police', 'a', NOW)]);
    await runCrawl({ db, adapters: [police], now: NOW });
    const later = new Date(NOW.getTime() + 10 * 60_000);
    expect(await runCrawl({ db, adapters: [police], now: later })).toMatchObject({
      sources: [{ result: 'skipped-interval' }],
    });
    await runCrawl({ db, adapters: [police], now: later, force: true });
    expect(police.calls).toBe(2);
  });

  it('重複爬到同一筆只更新 lastSeenAt', async () => {
    addTask(db, { sourceIds: ['police'] });
    const police = fakeAdapter('police', () => [item('police', 'a', NOW)]);
    await runCrawl({ db, adapters: [police], now: NOW });
    const later = new Date(NOW.getTime() + 2 * 3600_000);
    await runCrawl({ db, adapters: [police], now: later });
    const rows = db.select().from(foundItems).all();
    expect(rows).toHaveLength(1);
    expect(rows[0].firstSeenAt).toEqual(NOW);
    expect(rows[0].lastSeenAt).toEqual(later);
  });

  it('0 筆視為錯誤、被擋下標成 blocked，其他來源照常', async () => {
    addTask(db, { sourceIds: ['police', 'tra', 'youbike'] });
    const police = fakeAdapter('police', () => []);
    const tra = fakeAdapter('tra', () => {
      throw new BlockedError('403');
    });
    const youbike = fakeAdapter('youbike', () => [item('youbike', 'y', NOW)]);
    const report = await runCrawl({ db, adapters: [police, tra, youbike], now: NOW, log: vi.fn() });
    expect(report).toMatchObject({
      sources: [
        { sourceId: 'police', result: 'error' },
        { sourceId: 'tra', result: 'blocked' },
        { sourceId: 'youbike', result: 'ok' },
      ],
    });
    const states = Object.fromEntries(db.select().from(sourceState).all().map((s) => [s.sourceId, s.status]));
    expect(states).toEqual({ police: 'error', tra: 'blocked', youbike: 'ok' });
  });
});
