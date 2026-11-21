import Link from 'next/link';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { jobRuns, sourceState } from '@/shared/db/schema';
import { getDb } from '@/shared/db/singleton';
import { fmtDate, fmtDateTime, STATUS_LABEL } from '@/shared/format';
import { listTasks } from '@/shared/tasks';
import { SOURCE_IDS, SOURCE_INFO } from '@/sources/types';

export default function Home() {
  return (
    <Suspense fallback={<p className="text-stone-500">載入中…</p>}>
      <TaskList />
      <SourceStatus />
    </Suspense>
  );
}

async function TaskList() {
  await connection();
  const all = listTasks(getDb());
  const active = all.filter((t) => t.status === 'active');
  const ended = all.filter((t) => t.status !== 'active');

  return (
    <div className="space-y-10">
      <section>
        <h1 className="mb-4 text-xl font-semibold">進行中的任務</h1>
        {active.length === 0 ? (
          <div className="card text-stone-500">
            目前沒有進行中的任務，爬蟲與 Claude 判斷都不會執行。
            <Link href="/tasks/new" className="ml-2 text-accent underline">
              新增一個
            </Link>
          </div>
        ) : (
          <ul className="space-y-3">
            {active.map((t) => (
              <li key={t.id}>
                <Link href={`/tasks/${t.id}`} className="card block hover:border-accent">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <div className="font-medium">{t.title}</div>
                      <div className="mt-1 text-sm text-stone-500">
                        遺失於 {fmtDateTime(t.lostFrom)}
                        {t.places.length > 0 && ` · ${t.places.map((p) => p.text).join('、')}`}
                      </div>
                      <div className="mt-1 text-xs text-stone-400">到期 {fmtDate(t.expiresAt)}</div>
                    </div>
                    <div className="shrink-0 text-right text-sm">
                      {t.highCount > 0 && (
                        <span className="rounded-full bg-accent px-2 py-0.5 text-white">{t.highCount} 個高分候選</span>
                      )}
                      {t.highCount === 0 && <span className="text-stone-500">{t.openCount} 個候選</span>}
                    </div>
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      {ended.length > 0 && (
        <section>
          <h2 className="mb-3 text-sm font-semibold text-stone-500">已結束</h2>
          <ul className="divide-y divide-stone-200 rounded-xl border border-stone-200 bg-white text-sm dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
            {ended.map((t) => (
              <li key={t.id}>
                <Link href={`/tasks/${t.id}`} className="flex justify-between px-4 py-2 hover:bg-stone-50 dark:hover:bg-stone-800">
                  <span>{t.title}</span>
                  <span className="text-stone-500">
                    {STATUS_LABEL[t.status]} · {fmtDate(t.endedAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

async function SourceStatus() {
  await connection();
  const db = getDb();
  const states = new Map(db.select().from(sourceState).all().map((s) => [s.sourceId, s]));
  const jobs = new Map(db.select().from(jobRuns).all().map((j) => [j.name, j]));
  const jobText = (name: 'crawl' | 'judge') => {
    const j = jobs.get(name);
    if (!j) return '尚未執行';
    const status = { ok: '', skipped: '（沒有進行中任務，略過）', error: '（有錯誤）' }[j.lastStatus];
    return `${fmtDateTime(j.lastRunAt)}${status}`;
  };
  return (
    <section className="mt-10">
      <h2 className="mb-3 text-sm font-semibold text-stone-500">背景工作</h2>
      <p className="mb-6 text-sm text-stone-500">
        網頁開著時自動執行：每 15 分鐘檢查一次，每天 21:00 判斷。上次爬取 {jobText('crawl')}；上次判斷 {jobText('judge')}。
      </p>
      <h2 className="mb-3 text-sm font-semibold text-stone-500">資料來源狀態</h2>
      <ul className="grid gap-3 sm:grid-cols-3">
        {SOURCE_IDS.map((id) => {
          const s = states.get(id);
          const bad = s?.status === 'error' || s?.status === 'blocked';
          return (
            <li key={id} className={`card text-sm ${bad ? 'border-red-300 dark:border-red-900' : ''}`}>
              <div className="font-medium">{SOURCE_INFO[id].name}</div>
              <div className="mt-1 text-stone-500">
                {!s ? '尚未爬取' : s.status === 'ok' ? `正常 · ${fmtDateTime(s.lastSuccessAt)}` : s.status === 'blocked' ? '被擋下' : '失敗'}
              </div>
              {bad && (
                <>
                  <div className="mt-1 text-xs break-all text-red-600">{s?.lastError}</div>
                  <a href={SOURCE_INFO[id].manualUrl} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs text-accent underline">
                    手動查詢
                  </a>
                </>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
