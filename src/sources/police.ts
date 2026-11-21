import { parse } from 'csv-parse/sync';
import { parseAdminArea } from '@/shared/taiwan';
import { politeFetchText } from './http';
import { ParseError, type FoundItem, type SourceAdapter } from './types';

// 警政署「警察機關失物招領網路公告數位批次檔案」 https://data.gov.tw/dataset/7317
export const POLICE_CSV_URL =
  'https://opdadm.moi.gov.tw/api/v1/no-auth/resource/api/dataset/E1060AE4-ACCE-4960-9EDC-EF52681B9570/resource/63D427C8-CC6E-4940-9F49-40A07DEA121F/download';

const REQUIRED = ['OP_AC_RCNO', 'OP_AC_UNIT_NM1', 'OP_AC_UNIT_NM3', 'OP_PU_DATE', 'OP_PU_PLACE', 'OP_AN_CONTENT'];

const stripBom = (s: string) => s.replace(/^﻿/, '').trim();

/** `'202611201530'`（含單引號）→ 台灣時間 Date */
export function parsePoliceDate(raw: string): Date | undefined {
  const m = /^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/.exec(raw.replace(/'/g, '').trim());
  if (!m) return undefined;
  const [, y, mo, d, hh, mi] = m;
  const date = new Date(`${y}-${mo}-${d}T${hh}:${mi}:00+08:00`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}

/** 「拾得人拾獲：皮夾1個，請失主…」→「皮夾1個」；不符合格式就回傳原文 */
export function extractPoliceTitle(content: string): string {
  const m = /拾獲：(.+?)，請失主/.exec(content);
  return (m ? m[1] : content).trim();
}

export function parsePoliceCsv(text: string, now: Date): FoundItem[] {
  const rows = parse(text, { columns: true, bom: true, skip_empty_lines: true, relax_column_count: true }) as Record<
    string,
    string
  >[];
  if (rows.length === 0) throw new ParseError('警政 CSV 沒有資料');
  const header = Object.keys(rows[0]).map(stripBom);
  const missing = REQUIRED.filter((c) => !header.includes(c));
  if (missing.length) throw new ParseError(`警政 CSV 缺少欄位：${missing.join(', ')}`);

  // 允許的最晚拾獲時間：資料裡有少量打錯的未來日期
  const latest = now.getTime() + 24 * 3600_000;
  const items: FoundItem[] = [];
  for (const raw of rows) {
    const r: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw)) r[stripBom(k)] = stripBom(v ?? '');
    if (r.OP_AC_RCNO === '收據編號' || !r.OP_AC_RCNO) continue; // 第 2 列是中文欄位名稱
    const foundAt = parsePoliceDate(r.OP_PU_DATE);
    if (foundAt && foundAt.getTime() > latest) continue;
    const { city, district } = parseAdminArea(r.OP_PU_PLACE);
    items.push({
      sourceId: 'police',
      externalId: r.OP_AC_RCNO,
      title: extractPoliceTitle(r.OP_AN_CONTENT),
      description: r.OP_AN_CONTENT,
      foundAt,
      placeText: r.OP_PU_PLACE,
      city,
      district,
      custodian: [r.OP_AC_UNIT_NM2, r.OP_AC_UNIT_NM3].filter(Boolean).pop() ?? r.OP_AC_UNIT_NM1,
      raw: r,
    });
  }
  return items;
}

export const policeAdapter: SourceAdapter = {
  id: 'police',
  name: '警察機關拾得物招領',
  minIntervalMinutes: 20 * 60, // 資料每日更新一次
  manualUrl: 'https://data.gov.tw/dataset/7317',
  async fetchItems({ now }) {
    const text = await politeFetchText(POLICE_CSV_URL, 180_000);
    return parsePoliceCsv(text, now);
  },
};
