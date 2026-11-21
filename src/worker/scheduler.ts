// Server 內建排程：Next.js server 啟動時開始，server 關閉就停止。
// 每次 tick：
//   1. 爬取（各來源自己的最短間隔決定要不要真的抓；沒有進行中任務就什麼都不做）
//   2. 判斷：每天 21:00 之後跑一次；有從沒判斷過的新任務也會馬上跑
// Mac 睡眠時 timer 會暫停，醒來後的下一次 tick 會補上錯過的工作。
import { and, eq, isNull } from 'drizzle-orm';
import { tasks } from '@/shared/db/schema';
import { activeTasks } from './gate';
import { crawlJob, getJobRun, judgeJob, type JobDeps } from './jobs';

export const TICK_MS = 15 * 60_000;
/** 每天判斷的時間（台灣時間） */
export const JUDGE_HOUR = 21;

const TPE_OFFSET = 8 * 3600_000;
const DAY = 24 * 3600_000;

/** 最近一個已經過去的 21:00（台灣時間） */
export function lastJudgeSlot(now: Date, hour = JUDGE_HOUR): Date {
  const local = now.getTime() + TPE_OFFSET;
  const todaySlot = Math.floor(local / DAY) * DAY + hour * 3600_000;
  const slot = local >= todaySlot ? todaySlot : todaySlot - DAY;
  return new Date(slot - TPE_OFFSET);
}

export function isJudgeDue(deps: Pick<JobDeps, 'db'>, now: Date): boolean {
  const active = activeTasks(deps.db, now);
  if (active.length === 0) return false;
  if (active.some((t) => !t.lastJudgedAt)) return true; // 新任務不用等到晚上
  const last = getJobRun(deps.db, 'judge')?.lastRunAt;
  return !last || last.getTime() < lastJudgeSlot(now).getTime();
}

export async function tick(deps: JobDeps): Promise<void> {
  const now = deps.now?.() ?? new Date();
  await crawlJob(deps);
  if (isJudgeDue(deps, now)) await judgeJob(deps);
}

interface SchedulerHandle {
  stop: () => void;
  kick: () => void;
}

const g = globalThis as unknown as { __fmsScheduler?: SchedulerHandle };

/** 啟動排程（同一個 process 只會啟動一次）。第一次 tick 在 delayMs 後。 */
export function startScheduler(deps: JobDeps, { intervalMs = TICK_MS, delayMs = 5_000 } = {}): SchedulerHandle {
  if (g.__fmsScheduler) return g.__fmsScheduler;
  let running = false;
  let again = false;
  const run = async () => {
    if (running) {
      again = true; // 執行中又被 kick：跑完再跑一次
      return;
    }
    running = true;
    try {
      do {
        again = false;
        await tick(deps);
      } while (again);
    } catch (e) {
      deps.log?.(`排程執行失敗：${e instanceof Error ? e.stack : String(e)}`);
    } finally {
      running = false;
    }
  };
  const first = setTimeout(run, delayMs);
  const timer = setInterval(run, intervalMs);
  first.unref?.();
  timer.unref?.();
  g.__fmsScheduler = {
    stop: () => {
      clearTimeout(first);
      clearInterval(timer);
      g.__fmsScheduler = undefined;
    },
    kick: () => void run(),
  };
  deps.log?.(`排程已啟動：每 ${intervalMs / 60_000} 分鐘檢查一次，每天 ${JUDGE_HOUR}:00 判斷`);
  return g.__fmsScheduler;
}

/** 例如建立任務後呼叫：不等下一次 tick，立刻在背景跑一次 */
export function kickScheduler() {
  g.__fmsScheduler?.kick();
}

/** 是否有從沒判斷過的進行中任務（給 UI 顯示「準備中」用） */
export function hasPendingTasks(db: JobDeps['db']) {
  return !!db
    .select({ id: tasks.id })
    .from(tasks)
    .where(and(eq(tasks.status, 'active'), isNull(tasks.lastJudgedAt)))
    .get();
}
