import Link from 'next/link';
import { notFound } from 'next/navigation';
import { connection } from 'next/server';
import { Suspense } from 'react';
import { endTaskAction, extendTaskAction, undoVerdictAction, verdictAction } from '@/app/actions';
import { getDb } from '@/shared/db/singleton';
import { isEmptyGeo, parseTaskGeo } from '@/shared/geo';
import { manualSourcesFor } from '@/shared/manual-sources';
import { fmtDate, fmtDateTime, fmtFoundAt, STATUS_LABEL } from '@/shared/format';
import { getTaskDetail } from '@/shared/tasks';
import { SOURCE_INFO } from '@/sources/types';

export default function TaskPage({ params }: PageProps<'/tasks/[id]'>) {
  return (
    <Suspense fallback={<p className="text-stone-500">載入中…</p>}>
      <TaskDetail params={params} />
    </Suspense>
  );
}

type Detail = NonNullable<ReturnType<typeof getTaskDetail>>;
type Row = Detail['candidates'][number];

async function TaskDetail({ params }: { params: PageProps<'/tasks/[id]'>['params'] }) {
  await connection();
  const { id } = await params;
  const taskId = Number(id);
  if (!Number.isInteger(taskId) || taskId <= 0) notFound();
  const detail = getTaskDetail(getDb(), taskId);
  if (!detail) notFound();
  const { task, photos, candidates } = detail;
  const active = task.status === 'active';

  const open = candidates.filter((r) => !r.c.userVerdict || r.c.userVerdict === 'unsure');
  const yes = candidates.filter((r) => r.c.userVerdict === 'yes');
  const no = candidates.filter((r) => r.c.userVerdict === 'no');

  return (
    <div className="space-y-8">
      <div>
        <Link href="/" className="text-sm text-stone-500 hover:underline">
          ← 所有任務
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold">{task.title}</h1>
            <p className="mt-1 text-sm text-stone-500">
              {STATUS_LABEL[task.status]}
              {active ? ` · 到期 ${fmtDate(task.expiresAt)}` : ` · ${fmtDate(task.endedAt)}`}
              {task.lastJudgedAt && ` · 上次判斷 ${fmtDateTime(task.lastJudgedAt)}`}
            </p>
          </div>
          {active && (
            <div className="flex gap-2">
              <form action={extendTaskAction}>
                <input type="hidden" name="taskId" value={task.id} />
                <button className="btn-ghost">延長 30 天</button>
              </form>
              <form action={endTaskAction}>
                <input type="hidden" name="taskId" value={task.id} />
                <input type="hidden" name="status" value="found" />
                <button className="btn-ghost">已找到</button>
              </form>
              <form action={endTaskAction}>
                <input type="hidden" name="taskId" value={task.id} />
                <input type="hidden" name="status" value="abandoned" />
                <button className="btn-ghost">放棄</button>
              </form>
            </div>
          )}
        </div>
      </div>

      <section className="card grid gap-3 text-sm sm:grid-cols-[8rem_1fr]">
        <div className="text-stone-500">遺失時間</div>
        <div>
          {fmtDateTime(task.lostFrom)}
          {task.lostTo && ` ～ ${fmtDateTime(task.lostTo)}`}
        </div>
        {task.category && (
          <>
            <div className="text-stone-500">類別</div>
            <div>{task.category}</div>
          </>
        )}
        {task.description && (
          <>
            <div className="text-stone-500">描述</div>
            <div className="whitespace-pre-wrap">{task.description}</div>
          </>
        )}
        <div className="text-stone-500">地點</div>
        <div>{task.places.length ? task.places.map((p) => p.text).join('、') : '未指定'}</div>
        <div className="text-stone-500">系統辨識</div>
        <div>
          <GeoSummary task={task} />
        </div>
        <div className="text-stone-500">監看來源</div>
        <div>{task.sourceIds.map((s) => SOURCE_INFO[s].name).join('、')}</div>
        {photos.length > 0 && (
          <>
            <div className="text-stone-500">照片</div>
            <div className="flex flex-wrap gap-2">
              {photos.map((p) => (
                <a key={p.id} href={`/photos/${task.id}/${p.file}`} target="_blank" rel="noreferrer">
                  {/* eslint-disable-next-line @next/next/no-img-element -- 本機檔案，不需要最佳化 */}
                  <img src={`/photos/${task.id}/${p.file}`} alt="物品照片" className="h-24 w-24 rounded-lg object-cover" />
                </a>
              ))}
            </div>
          </>
        )}
      </section>

      <ManualSources task={task} />

      {yes.length > 0 && (
        <section>
          <h2 className="mb-3 font-semibold">就是這個</h2>
          <ul className="space-y-3">
            {yes.map((r) => (
              <CandidateCard key={r.item.id} row={r} taskId={task.id} active={false} />
            ))}
          </ul>
        </section>
      )}

      <section>
        <h2 className="mb-3 font-semibold">可能的候選（{open.length}）</h2>
        {open.length === 0 ? (
          <p className="card text-sm text-stone-500">
            {task.lastJudgedAt
              ? '目前沒有符合的候選。之後每天 21:00 會比對新資料。'
              : active
                ? '正在背景爬取與比對，通常幾分鐘內完成，重新整理即可看到結果。'
                : '這個任務沒有判斷過。'}
          </p>
        ) : (
          <ul className="space-y-3">
            {open.map((r) => (
              <CandidateCard key={r.item.id} row={r} taskId={task.id} active={active} />
            ))}
          </ul>
        )}
      </section>

      {no.length > 0 && (
        <details>
          <summary className="cursor-pointer text-sm text-stone-500">已排除（{no.length}）</summary>
          <ul className="mt-3 space-y-2">
            {no.map((r) => (
              <li key={r.item.id} className="flex items-center justify-between rounded-lg border border-stone-200 px-3 py-2 text-sm dark:border-stone-800">
                <span className="text-stone-500">
                  {r.item.title} · {SOURCE_INFO[r.item.sourceId].name}
                </span>
                <form action={undoVerdictAction}>
                  <input type="hidden" name="taskId" value={task.id} />
                  <input type="hidden" name="itemId" value={r.item.id} />
                  <button className="text-xs text-accent hover:underline">復原</button>
                </form>
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function ManualSources({ task }: { task: Detail['task'] }) {
  const list = manualSourcesFor(task);
  if (list.length === 0) return null;
  return (
    <section className="card border-amber-300 bg-amber-50/50 text-sm dark:border-amber-900 dark:bg-amber-950/20">
      <h2 className="font-semibold">也請手動查詢</h2>
      <p className="mt-1 text-stone-500">任務內容提到這些業者，但它們的資料無法自動比對。</p>
      <ul className="mt-3 space-y-2">
        {list.map(({ source, links }) => (
          <li key={source.id}>
            <span className="font-medium">{source.name}</span>
            <span className="ml-2 text-xs text-stone-500">（{source.reason}）</span>
            <div className="mt-1 flex flex-wrap gap-3">
              {links.map((l) => (
                <a key={l.url} href={l.url} target="_blank" rel="noreferrer" className="text-accent underline">
                  {l.label}
                </a>
              ))}
              {source.phone && (
                <a href={`tel:${source.phone}`} className="text-accent">
                  客服 {source.phone}
                </a>
              )}
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

function GeoSummary({ task }: { task: Detail['task'] }) {
  const geo = parseTaskGeo(task);
  if (isEmptyGeo(geo)) {
    return <span className="text-amber-700 dark:text-amber-400">沒有辨識到地點，比對時不會考慮距離。可以寫縣市區、車站或車次。</span>;
  }
  const chip = (text: string, key: string) => (
    <span key={key} className="mr-1 mb-1 inline-block rounded-md bg-accent-soft px-2 py-0.5 text-xs text-stone-700 dark:bg-stone-800 dark:text-stone-300">
      {text}
    </span>
  );
  return (
    <div>
      {geo.areas.filter((a) => a.district || !geo.areas.some((b) => b.city === a.city && b.district)).map((a) => chip(`${a.city}${a.district ?? ''}`, `a${a.city}${a.district}`))}
      {geo.stations.map((s) => chip(`臺鐵${s.name}站`, `s${s.code}`))}
      {geo.trainNos.map((n) => chip(`車次 ${n}`, `t${n}`))}
      {geo.stations.length >= 2 && <div className="mt-1 text-xs text-stone-500">路線：{geo.stations.map((s) => s.name).join(' → ')}（沿線車站的拾得物分數較高）</div>}
    </div>
  );
}

const LEVEL_STYLE = {
  high: 'bg-accent text-white',
  medium: 'bg-amber-100 text-amber-900 dark:bg-amber-900/40 dark:text-amber-200',
  low: 'bg-stone-200 text-stone-700 dark:bg-stone-800 dark:text-stone-300',
} as const;

function CandidateCard({ row, taskId, active }: { row: Row; taskId: number; active: boolean }) {
  const { c, item } = row;
  const pct = Math.round((c.finalScore ?? 0) * 100);
  return (
    <li className="card">
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0">
          <div className="font-medium break-words">{item.title}</div>
          <div className="mt-1 text-sm text-stone-500">
            {SOURCE_INFO[item.sourceId].name} · 拾獲 {fmtFoundAt(item.foundAt)}
            {item.placeText && ` · ${item.placeText}`}
          </div>
          {item.custodian && (
            <div className="mt-1 text-sm">
              保管：{item.custodian}
              {item.custodianPhone && (
                <a href={`tel:${item.custodianPhone}`} className="ml-2 text-accent">
                  {item.custodianPhone}
                </a>
              )}
            </div>
          )}
        </div>
        <span className={`shrink-0 rounded-full px-2 py-0.5 text-sm font-medium ${LEVEL_STYLE[c.level ?? 'low']}`} title={`Claude ${c.llmScore} × 規則 ${c.ruleScore}`}>
          {pct}%
        </span>
      </div>

      {(c.reasons?.length || c.concerns?.length) ? (
        <ul className="mt-3 space-y-1 text-sm">
          {c.reasons?.map((r, i) => (
            <li key={`r${i}`} className="text-stone-700 dark:text-stone-300">
              ＋ {r}
            </li>
          ))}
          {c.concerns?.map((r, i) => (
            <li key={`c${i}`} className="text-stone-500">
              － {r}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        {active &&
          (
            [
              ['yes', '就是這個', 'btn-primary'],
              ['no', '不是', 'btn-ghost'],
              ['unsure', '不確定', 'btn-ghost'],
            ] as const
          ).map(([verdict, label, cls]) => (
            <form key={verdict} action={verdictAction}>
              <input type="hidden" name="taskId" value={taskId} />
              <input type="hidden" name="itemId" value={item.id} />
              <input type="hidden" name="verdict" value={verdict} />
              <button className={`${cls} ${c.userVerdict === verdict ? 'ring-2 ring-accent' : ''}`}>{label}</button>
            </form>
          ))}
        {item.url && (
          <a href={item.url} target="_blank" rel="noreferrer" className="ml-auto text-xs text-accent hover:underline">
            原始公告
          </a>
        )}
      </div>
    </li>
  );
}
