// 背景工作的共用包裝：lock、執行紀錄。CLI 與 server 內的排程器都走這裡，避免同時跑兩份。
import { eq } from 'drizzle-orm';
import type { RunClaude } from '@/judge/claude';
import type { Db } from '@/shared/db/client';
import { jobRuns, type JobName } from '@/shared/db/schema';
import type { SourceAdapter } from '@/sources/types';
import { runCrawl, type CrawlReport } from './crawl';
import { runJudge, type JudgeReport } from './judge';
import { acquireLock } from './lock';
import { notifyNewCandidates, type Notifier } from './notify';

export interface JobDeps {
  db: Db;
  adapters: SourceAdapter[];
  runClaude: RunClaude;
  /** null = 不發通知 */
  notifier: Notifier | null;
  lockDir: string;
  log?: (msg: string) => void;
  now?: () => Date;
}

export function getJobRun(db: Db, name: JobName) {
  return db.select().from(jobRuns).where(eq(jobRuns.name, name)).get();
}

function recordJobRun(db: Db, name: JobName, values: Omit<typeof jobRuns.$inferInsert, 'name'>) {
  db.insert(jobRuns)
    .values({ name, ...values })
    .onConflictDoUpdate({ target: jobRuns.name, set: values })
    .run();
}

async function withLock<T>(deps: JobDeps, name: JobName, fn: () => Promise<T>): Promise<T | 'locked'> {
  const release = acquireLock(deps.lockDir, name);
  if (!release) {
    deps.log?.(`上一次 ${name} 還在執行，略過。`);
    return 'locked';
  }
  try {
    return await fn();
  } finally {
    release();
  }
}

export function crawlJob(deps: JobDeps, opts: { force?: boolean } = {}): Promise<CrawlReport | 'locked'> {
  return withLock(deps, 'crawl', async () => {
    const start = deps.now?.() ?? new Date();
    const report = await runCrawl({ db: deps.db, adapters: deps.adapters, now: start, force: opts.force, log: deps.log });
    const failed = !report.skipped ? report.sources.filter((s) => s.result === 'error' || s.result === 'blocked') : [];
    recordJobRun(deps.db, 'crawl', {
      lastRunAt: start,
      lastStatus: report.skipped ? 'skipped' : failed.length ? 'error' : 'ok',
      lastError: failed.length ? failed.map((f) => `${f.sourceId}: ${'error' in f ? f.error : ''}`).join('; ') : null,
      lastDurationMs: Date.now() - start.getTime(),
    });
    return report;
  });
}

export function judgeJob(deps: JobDeps): Promise<JudgeReport | 'locked'> {
  return withLock(deps, 'judge', async () => {
    const start = deps.now?.() ?? new Date();
    const report = await runJudge({ db: deps.db, runClaude: deps.runClaude, now: start, log: deps.log });
    if (!report.skipped && deps.notifier) {
      const sent = await notifyNewCandidates(deps.db, deps.notifier, start, deps.log);
      deps.log?.(`發出 ${sent} 則通知`);
    }
    const errors = !report.skipped ? report.tasks.filter((t) => t.error) : [];
    recordJobRun(deps.db, 'judge', {
      lastRunAt: start,
      lastStatus: report.skipped ? 'skipped' : errors.length ? 'error' : 'ok',
      lastError: errors.length ? errors.map((t) => `#${t.taskId}: ${t.error}`).join('; ') : null,
      lastDurationMs: Date.now() - start.getTime(),
    });
    return report;
  });
}
