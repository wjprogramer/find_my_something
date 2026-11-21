// 規則預篩：不花 token，濾掉明顯不可能的，並給一個 0～1 的規則分數。
import type { foundItems, tasks } from '@/shared/db/schema';

type Task = typeof tasks.$inferSelect;
type Item = typeof foundItems.$inferSelect;

const DAY = 24 * 3600_000;
/** 只有日期的來源（台鐵、YouBike）拾獲時間是當天 00:00，允許往前 1 天 */
const EARLY_SLACK = DAY;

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

/**
 * 地點分數：同區 1、同縣市 0.7、未知 0.5、不同縣市 0.2。
 * 不同縣市不直接排除：搭車、搭機時遺失的東西可能在別的縣市被送交。
 */
export function placeScore(task: Task, item: Item): number {
  const cities = task.places.map((p) => p.city).filter(Boolean);
  if (!cities.length || !item.city) return 0.5;
  if (task.places.some((p) => p.city === item.city && p.district && p.district === item.district)) return 1;
  if (cities.includes(item.city)) return 0.7;
  return 0.2;
}

export function ruleScore(task: Task, item: Item): RuleResult {
  const t = timeScore(task, item);
  if (t === null) return { pass: false, score: 0, reason: '拾獲時間早於遺失時間' };
  const p = placeScore(task, item);
  return { pass: true, score: Math.round(t * p * 100) / 100, reason: `時間 ${t.toFixed(2)} × 地點 ${p.toFixed(2)}` };
}

/** 最終分數：規則分數只往下調，不會把 Claude 判斷的低分拉高 */
export function finalScore(llm: number, rule: number): number {
  return Math.round(llm * (0.5 + 0.5 * rule) * 100) / 100;
}
