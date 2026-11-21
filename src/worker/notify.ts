// macOS 系統通知。內容只放任務名稱與候選數（可能出現在鎖定畫面），細節到網頁看。
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { and, eq, gte, isNull } from 'drizzle-orm';
import { SCORE, WEB_URL } from '@/shared/config';
import type { Db } from '@/shared/db/client';
import { candidates, tasks } from '@/shared/db/schema';

export interface Notification {
  title: string;
  message: string;
  url: string;
}

export type Notifier = (n: Notification) => Promise<void>;

const run = (cmd: string, args: string[]) =>
  new Promise<void>((resolve, reject) => execFile(cmd, args, { timeout: 15_000 }, (e) => (e ? reject(e) : resolve())));

const TERMINAL_NOTIFIER = ['/opt/homebrew/bin/terminal-notifier', '/usr/local/bin/terminal-notifier'];

/** 有 terminal-notifier 就用（點擊可開網頁），否則退回 osascript。參數一律走 argv，不經過 shell。 */
export const macNotifier: Notifier = async ({ title, message, url }) => {
  const tn = TERMINAL_NOTIFIER.find((p) => fs.existsSync(p));
  if (tn) {
    try {
      await run(tn, ['-title', title, '-message', message, '-open', url, '-group', 'find-my-something']);
      return;
    } catch {
      // 常見原因：系統設定尚未允許 terminal-notifier 發通知 → 改用 osascript
    }
  }
  await run('osascript', [
    '-e', 'on run argv',
    '-e', 'display notification (item 2 of argv) with title (item 1 of argv)',
    '-e', 'end run',
    title,
    message,
  ]);
};

/** 每個任務一則彙總通知；同一候選只通知一次。回傳發出的通知數。 */
export async function notifyNewCandidates(
  db: Db,
  notifier: Notifier,
  now = new Date(),
  log: (msg: string) => void = () => {},
): Promise<number> {
  const rows = db
    .select({ taskId: candidates.taskId, itemId: candidates.itemId, title: tasks.title })
    .from(candidates)
    .innerJoin(tasks, eq(candidates.taskId, tasks.id))
    .where(
      and(
        eq(tasks.status, 'active'),
        gte(candidates.finalScore, SCORE.notify),
        isNull(candidates.notifiedAt),
        isNull(candidates.userVerdict),
      ),
    )
    .all();

  const byTask = new Map<number, { title: string; itemIds: string[] }>();
  for (const r of rows) {
    const g = byTask.get(r.taskId) ?? { title: r.title, itemIds: [] };
    g.itemIds.push(r.itemId);
    byTask.set(r.taskId, g);
  }

  let sent = 0;
  for (const [taskId, g] of byTask) {
    try {
      await notifier({
        title: '找東西：有新的可能候選',
        message: `「${g.title}」有 ${g.itemIds.length} 個新候選`,
        url: `${WEB_URL}/tasks/${taskId}`,
      });
    } catch (e) {
      // 通知失敗不影響判斷結果；notifiedAt 保持空的，下次判斷後再試
      log(`通知失敗（任務 #${taskId}）：${e instanceof Error ? e.message.split('\n')[0] : String(e)}`);
      continue;
    }
    db.update(candidates)
      .set({ notifiedAt: now })
      .where(and(eq(candidates.taskId, taskId), gte(candidates.finalScore, SCORE.notify), isNull(candidates.notifiedAt)))
      .run();
    sent++;
  }
  return sent;
}
