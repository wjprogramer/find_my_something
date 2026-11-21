import { beforeEach, describe, expect, it } from 'vitest';
import { openDb, type Db } from '@/shared/db/client';
import { candidates, foundItems, tasks } from '@/shared/db/schema';
import { PhotoError, validatePhotos } from '@/shared/photos';
import { createTask, endTask, extendTask, getTaskDetail, listTasks, parseLocalDateTime, setVerdict, taskInputSchema } from '@/shared/tasks';

const NOW = new Date('2026-11-21T12:00:00+08:00');
const DAY = 24 * 3600_000;

const base = {
  title: '黑色長夾',
  description: '皮革，內有悠遊卡',
  lostFrom: '2026-11-20T08:00',
  places: '臺北市大安區忠孝東路\n\n板橋車站',
  sourceIds: ['police', 'tra'],
};

describe('taskInputSchema', () => {
  it('datetime-local 視為台灣時間', () => {
    expect(parseLocalDateTime('2026-11-20T08:00')?.toISOString()).toBe('2026-11-20T00:00:00.000Z');
    expect(parseLocalDateTime('bad')).toBeUndefined();
  });

  it('驗證錯誤', () => {
    const r = taskInputSchema.safeParse({ ...base, title: '', sourceIds: [], lostTo: '2026-11-19T08:00' });
    expect(r.success).toBe(false);
    const paths = r.error!.issues.map((i) => i.path[0]);
    expect(paths).toEqual(expect.arrayContaining(['title', 'sourceIds']));
  });

  it('最晚不能早於最早', () => {
    const r = taskInputSchema.safeParse({ ...base, lostTo: '2026-11-19T08:00' });
    expect(r.success).toBe(false);
    expect(r.error!.issues[0].path).toEqual(['lostTo']);
  });

  it('不接受未知來源', () => {
    expect(taskInputSchema.safeParse({ ...base, sourceIds: ['evil'] }).success).toBe(false);
  });
});

describe('任務操作', () => {
  let db: Db;
  beforeEach(() => {
    db = openDb(':memory:');
  });

  it('建立：解析地點、預設 30 天到期', () => {
    const t = createTask(db, base, NOW);
    expect(t.status).toBe('active');
    expect(t.places).toEqual([
      { text: '臺北市大安區忠孝東路', city: '臺北市', district: '大安區' },
      { text: '板橋車站' },
    ]);
    expect(t.expiresAt.getTime() - NOW.getTime()).toBe(30 * DAY);
  });

  it('結束後不能再延長，也不會被重複結束', () => {
    const t = createTask(db, base, NOW);
    endTask(db, t.id, 'abandoned', NOW);
    endTask(db, t.id, 'found', new Date(NOW.getTime() + DAY));
    extendTask(db, t.id, 30, NOW);
    const after = db.select().from(tasks).get()!;
    expect(after.status).toBe('abandoned');
    expect(after.endedAt).toEqual(NOW);
    expect(after.expiresAt).toEqual(t.expiresAt);
  });

  it('延長：從較晚的時間起算', () => {
    const t = createTask(db, { ...base, expiresInDays: 5 }, NOW);
    extendTask(db, t.id, 30, NOW);
    expect(db.select().from(tasks).get()!.expiresAt.getTime()).toBe(NOW.getTime() + 35 * DAY);
  });

  it('回饋「就是這個」會結束任務；低分候選不顯示但有回饋的會顯示', () => {
    const t = createTask(db, base, NOW);
    for (const [id, score] of [['police:a', 0.9], ['police:b', 0.1]] as const) {
      db.insert(foundItems)
        .values({ id, sourceId: 'police', externalId: id, title: id, firstSeenAt: NOW, lastSeenAt: NOW })
        .run();
      db.insert(candidates).values({ taskId: t.id, itemId: id, finalScore: score, level: 'high' }).run();
    }
    expect(getTaskDetail(db, t.id)!.candidates.map((r) => r.item.id)).toEqual(['police:a']);
    expect(listTasks(db)[0]).toMatchObject({ highCount: 1, openCount: 1 });

    setVerdict(db, t.id, 'police:b', 'no', NOW);
    expect(getTaskDetail(db, t.id)!.candidates.map((r) => r.item.id)).toEqual(['police:a', 'police:b']);

    setVerdict(db, t.id, 'police:a', 'yes', NOW);
    expect(db.select().from(tasks).get()!.status).toBe('found');
  });
});

describe('validatePhotos', () => {
  const img = (type: string, size = 10) => new File([new Uint8Array(size)], 'x', { type });
  it('忽略空檔、拒絕非圖片與過多張數', () => {
    expect(validatePhotos([img('image/png'), new File([], '')])).toHaveLength(1);
    expect(() => validatePhotos([img('text/html')])).toThrow(PhotoError);
    expect(() => validatePhotos(Array.from({ length: 6 }, () => img('image/jpeg')))).toThrow(PhotoError);
  });
});
