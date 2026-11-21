import { and, eq, gt, isNotNull, lte } from 'drizzle-orm';
import type { TaskGeo } from '@/shared/geo';
import { finalScore, ruleScore } from '@/judge/prefilter';
import { parseTaskGeo } from '@/shared/geo';
import { buildPrompt } from '@/judge/prompt';
import type { RunClaude } from '@/judge/claude';
import { SCORE } from '@/shared/config';
import type { Db } from '@/shared/db/client';
import { candidates, foundItems, tasks, type CandidateLevel } from '@/shared/db/schema';
import { activeTasks } from './gate';

/** 每次送給 Claude 的最多筆數 */
export const BATCH_SIZE = 120;

export const levelOf = (score: number): CandidateLevel =>
  score >= SCORE.notify ? 'high' : score >= SCORE.medium ? 'medium' : 'low';

export interface TaskJudgeReport {
  taskId: number;
  considered: number;
  sent: number;
  batches: number;
  stored: number;
  error?: string;
}

export type JudgeReport = { skipped: 'no-active-tasks' } | { skipped?: undefined; tasks: TaskJudgeReport[] };

/** 規則改進或任務修改後，用已存的 Claude 分數重算規則分數與最終分數（不呼叫 Claude） */
function rescoreExisting(db: Db, task: typeof tasks.$inferSelect, geo: TaskGeo) {
  const rows = db
    .select({ c: candidates, item: foundItems })
    .from(candidates)
    .innerJoin(foundItems, eq(candidates.itemId, foundItems.id))
    .where(and(eq(candidates.taskId, task.id), isNotNull(candidates.llmScore)))
    .all();
  db.transaction((tx) => {
    for (const { c, item } of rows) {
      const rule = ruleScore(task, item, geo).score;
      const fin = finalScore(c.llmScore!, rule);
      if (rule === c.ruleScore && fin === c.finalScore) continue;
      tx.update(candidates)
        .set({ ruleScore: rule, finalScore: fin, level: levelOf(fin) })
        .where(and(eq(candidates.taskId, c.taskId), eq(candidates.itemId, c.itemId)))
        .run();
    }
  });
}

export async function runJudge({
  db,
  runClaude,
  now = new Date(),
  log = () => {},
}: {
  db: Db;
  runClaude: RunClaude;
  now?: Date;
  log?: (msg: string) => void;
}): Promise<JudgeReport> {
  const active = activeTasks(db, now);
  if (active.length === 0) {
    log('沒有進行中的任務，不啟動 Claude。');
    return { skipped: 'no-active-tasks' };
  }

  const reports: TaskJudgeReport[] = [];
  for (const task of active) {
    // 只看上次判斷之後才第一次出現、且屬於這個任務勾選來源的拾得物
    const conds = [lte(foundItems.firstSeenAt, now)];
    if (task.lastJudgedAt) conds.push(gt(foundItems.firstSeenAt, task.lastJudgedAt));
    const items = db
      .select()
      .from(foundItems)
      .where(and(...conds))
      .all()
      .filter((i) => task.sourceIds.includes(i.sourceId));

    const geo = parseTaskGeo(task);
    rescoreExisting(db, task, geo);
    const scored = items
      .map((item) => ({ item, rule: ruleScore(task, item, geo) }))
      .filter((x) => x.rule.pass);
    const report: TaskJudgeReport = { taskId: task.id, considered: items.length, sent: scored.length, batches: 0, stored: 0 };

    try {
      const ruleById = new Map(scored.map((x) => [x.item.id, x.rule.score]));
      for (let i = 0; i < scored.length; i += BATCH_SIZE) {
        const batch = scored.slice(i, i + BATCH_SIZE).map((x) => x.item);
        log(`任務 #${task.id}：送出第 ${report.batches + 1} 批（${batch.length} 筆）給 Claude…`);
        const out = await runClaude(buildPrompt(task, batch));
        report.batches++;
        const allowed = new Set(batch.map((b) => b.id));
        db.transaction((tx) => {
          for (const c of out.candidates) {
            if (!allowed.has(c.itemId)) continue; // 忽略不在這批裡的 id（幻覺或注入）
            const rule = ruleById.get(c.itemId) ?? 0.5;
            const fin = finalScore(c.score, rule);
            const values = {
              ruleScore: rule,
              llmScore: c.score,
              finalScore: fin,
              level: levelOf(fin),
              reasons: c.reasons.slice(0, 5),
              concerns: c.concerns.slice(0, 5),
              judgedAt: now,
            };
            tx.insert(candidates)
              .values({ taskId: task.id, itemId: c.itemId, ...values })
              .onConflictDoUpdate({ target: [candidates.taskId, candidates.itemId], set: values })
              .run();
            report.stored++;
          }
        });
      }
      // 全部批次成功才前進水位線；失敗的話下次重判
      db.update(tasks).set({ lastJudgedAt: now }).where(eq(tasks.id, task.id)).run();
      log(`任務 #${task.id}：新資料 ${items.length} 筆，預篩後 ${scored.length} 筆，存入候選 ${report.stored} 筆`);
    } catch (e) {
      report.error = e instanceof Error ? e.message : String(e);
      log(`任務 #${task.id} 判斷失敗：${report.error}`);
    }
    reports.push(report);
  }
  return { tasks: reports };
}
