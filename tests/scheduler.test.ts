import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { RunClaude } from '@/judge/claude';
import { openDb, type Db } from '@/shared/db/client';
import { jobRuns, tasks } from '@/shared/db/schema';
import { createTask, endTask } from '@/shared/tasks';
import type { FoundItem, SourceAdapter } from '@/sources/types';
import { runCrawl } from '@/worker/crawl';
import { getJobRun, type JobDeps } from '@/worker/jobs';
import { isJudgeDue, lastJudgeSlot, startScheduler, tick } from '@/worker/scheduler';

const at = (s: string) => new Date(`${s}+08:00`);

describe('lastJudgeSlot', () => {
  it('21:00 之前 → 前一天 21:00；之後 → 當天 21:00', () => {
    expect(lastJudgeSlot(at('2026-11-21T10:00:00'))).toEqual(at('2026-11-20T21:00:00'));
    expect(lastJudgeSlot(at('2026-11-21T21:00:00'))).toEqual(at('2026-11-21T21:00:00'));
    expect(lastJudgeSlot(at('2026-11-21T23:59:00'))).toEqual(at('2026-11-21T21:00:00'));
    expect(lastJudgeSlot(at('2026-11-22T00:30:00'))).toEqual(at('2026-11-21T21:00:00'));
  });
});

describe('排程', () => {
  let db: Db;
  let lockDir: string;
  let fetches: number;
  let claude: ReturnType<typeof vi.fn<RunClaude>>;
  let now: Date;

  const adapter: SourceAdapter = {
    id: 'police',
    name: 'police',
    manualUrl: 'https://example.com',
    minIntervalMinutes: 20 * 60,
    async fetchItems(): Promise<FoundItem[]> {
      fetches++;
      return [{ sourceId: 'police', externalId: 'x', title: '皮夾', foundAt: at('2026-11-20T12:00:00'), raw: {} }];
    },
  };
  const deps = (): JobDeps => ({ db, adapters: [adapter], runClaude: claude, notifier: null, lockDir, now: () => now });
  const newTask = (lostFrom = '2026-11-20T08:00') =>
    createTask(db, { title: '皮夾', lostFrom, sourceIds: ['police'] }, now);

  beforeEach(() => {
    db = openDb(':memory:');
    lockDir = fs.mkdtempSync(path.join(os.tmpdir(), 'fms-test-'));
    fetches = 0;
    claude = vi.fn<RunClaude>(async () => ({ candidates: [] }));
    now = at('2026-11-21T10:00:00');
  });
  afterEach(() => fs.rmSync(lockDir, { recursive: true, force: true }));

  it('沒有任務：不爬、不叫 Claude', async () => {
    await tick(deps());
    expect(fetches).toBe(0);
    expect(claude).not.toHaveBeenCalled();
    expect(getJobRun(db, 'crawl')?.lastStatus).toBe('skipped');
  });

  it('新任務不等 21:00 就判斷；判斷過後要等到 21:00', async () => {
    newTask();
    expect(isJudgeDue(deps(), now)).toBe(true);
    await tick(deps());
    expect(fetches).toBe(1);
    expect(claude).toHaveBeenCalledTimes(1);

    now = at('2026-11-21T15:00:00');
    expect(isJudgeDue(deps(), now)).toBe(false);
    now = at('2026-11-21T21:05:00');
    expect(isJudgeDue(deps(), now)).toBe(true);
  });

  it('Mac 睡過 21:00，醒來後補判斷', async () => {
    newTask();
    db.update(tasks).set({ lastJudgedAt: at('2026-11-20T21:00:00') }).run();
    db.insert(jobRuns).values({ name: 'judge', lastRunAt: at('2026-11-20T21:00:00'), lastStatus: 'ok' }).run();
    now = at('2026-11-22T07:00:00'); // 21 日晚上睡著，22 日早上醒來
    expect(isJudgeDue(deps(), now)).toBe(true);
  });

  it('任務結束後就不再判斷', () => {
    const t = newTask();
    endTask(db, t.id, 'found', now);
    expect(isJudgeDue(deps(), now)).toBe(false);
  });

  it('新任務需要更早的資料時，不受最短間隔限制', async () => {
    newTask('2026-11-20T08:00');
    await runCrawl({ db, adapters: [adapter], now });
    expect(fetches).toBe(1);
    now = new Date(now.getTime() + 60_000);
    await runCrawl({ db, adapters: [adapter], now });
    expect(fetches).toBe(1); // 間隔內、範圍已涵蓋 → 略過
    newTask('2026-11-10T08:00');
    await runCrawl({ db, adapters: [adapter], now });
    expect(fetches).toBe(2); // 有更早的任務 → 回補
  });

  it('同一個 process 只啟動一次', () => {
    const a = startScheduler(deps(), { delayMs: 60_000 });
    const b = startScheduler(deps(), { delayMs: 60_000 });
    expect(a).toBe(b);
    a.stop();
  });
});
