import type { TaskStatus } from './db/schema';

export const STATUS_LABEL: Record<TaskStatus, string> = {
  active: '進行中',
  found: '已找到',
  abandoned: '已放棄',
  expired: '已到期',
};

const dateTime = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const dateOnly = new Intl.DateTimeFormat('zh-TW', {
  timeZone: 'Asia/Taipei',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export const fmtDateTime = (d?: Date | null) => (d ? dateTime.format(d) : '—');
export const fmtDate = (d?: Date | null) => (d ? dateOnly.format(d) : '—');

/** 判斷 UTC 時間在台灣是不是 00:00（只有日期的來源） */
export const isMidnightTaipei = (d: Date) => (d.getTime() + 8 * 3600_000) % (24 * 3600_000) === 0;

export const fmtFoundAt = (d?: Date | null) => (d ? (isMidnightTaipei(d) ? fmtDate(d) : fmtDateTime(d)) : '—');

/** Date → `<input type="datetime-local">` 的值（台灣時間） */
export function toLocalInput(d: Date): string {
  return new Date(d.getTime() + 8 * 3600_000).toISOString().slice(0, 16);
}
