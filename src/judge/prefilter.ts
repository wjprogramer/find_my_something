// 規則預篩：不花 token，濾掉明顯不可能的，並給一個 0～1 的規則分數。
import type { foundItems, tasks } from '@/shared/db/schema';
import { distanceToRouteKm, isEmptyGeo, parseTaskGeo, parseTraPlace, type TaskGeo } from '@/shared/geo';

type Task = typeof tasks.$inferSelect;
type Item = typeof foundItems.$inferSelect;

const DAY = 24 * 3600_000;
/** 只有日期的來源（台鐵、YouBike）拾獲時間是當天 00:00，允許往前 1 天 */
export const EARLY_SLACK = DAY;

export interface RuleResult {
  pass: boolean;
  score: number;
  reason: string;
}

export function timeScore(task: Task, item: Item): number | null {
  if (!item.foundAt) return 0.5;
  const found = item.foundAt.getTime();
  if (found < task.lostFrom.getTime() - EARLY_SLACK) return null; // 遺失前就被撿到：不可能
  const end = (task.lostTo ?? task.lostFrom).getTime();
  const lateDays = (found - end) / DAY;
  if (lateDays <= 3) return 1;
  // 3 天後線性下降，30 天降到 0.5，之後維持 0.5（送交警局可能很久之後才公告）
  return Math.max(0.5, 1 - ((lateDays - 3) / 27) * 0.5);
}

/** 拾獲時間是否在遺失當天～隔天（同一班車的判斷用） */
function sameTrip(task: Task, item: Item): boolean {
  if (!item.foundAt) return false;
  const f = item.foundAt.getTime();
  return f >= task.lostFrom.getTime() - EARLY_SLACK && f <= (task.lostTo ?? task.lostFrom).getTime() + 2 * DAY;
}

/**
 * 地點分數（取各訊號的最大值）：
 * - 臺鐵同一班車（且日期相符）、同一站：1
 * - 臺鐵車站在使用者路線上：依距離 0.9 / 0.75 / 0.5
 * - 同區 1、同縣市 0.7
 * - 任一方地點未知：0.5
 * - 都知道但對不上：0.2
 * 不同縣市不直接排除：搭車時遺失的東西可能在別的縣市被送交。
 */
export function placeScore(task: Task, item: Item, geo: TaskGeo = parseTaskGeo(task)): number {
  if (isEmptyGeo(geo)) return 0.5;
  const tra = item.sourceId === 'tra' ? parseTraPlace(item.placeText) : {};
  const known = !!(item.city || tra.station || tra.trainNo);
  if (!known) return 0.5;

  const scores: number[] = [];
  if (tra.trainNo && geo.trainNos.includes(tra.trainNo)) scores.push(sameTrip(task, item) ? 1 : 0.6);
  if (tra.station) {
    if (geo.stations.some((s) => s.code === tra.station!.code)) scores.push(1);
    if (geo.stations.length) {
      const d = distanceToRouteKm(tra.station, geo.stations);
      scores.push(d <= 5 ? 0.9 : d <= 12 ? 0.75 : d <= 30 ? 0.5 : 0.2); // 鐵路會彎，直線距離放寬
    }
  }
  if (item.city) {
    if (geo.areas.some((a) => a.city === item.city && a.district && a.district === item.district)) scores.push(1);
    else if (geo.areas.some((a) => a.city === item.city)) scores.push(0.7);
  }
  // 車上拾獲但車次對不上：不知道在哪裡撿到
  if (!scores.length && tra.trainNo && !tra.station && !item.city) return 0.5;
  return scores.length ? Math.max(...scores) : 0.2;
}

export function ruleScore(task: Task, item: Item, geo: TaskGeo = parseTaskGeo(task)): RuleResult {
  const t = timeScore(task, item);
  if (t === null) return { pass: false, score: 0, reason: '拾獲時間早於遺失時間' };
  const p = placeScore(task, item, geo);
  return { pass: true, score: Math.round(t * p * 100) / 100, reason: `時間 ${t.toFixed(2)} × 地點 ${p.toFixed(2)}` };
}

/** 最終分數：規則分數只往下調，不會把 Claude 判斷的低分拉高 */
export function finalScore(llm: number, rule: number): number {
  return Math.round(llm * (0.5 + 0.5 * rule) * 100) / 100;
}
