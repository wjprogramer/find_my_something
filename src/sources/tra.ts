import * as cheerio from 'cheerio';
import { parseTraPlace } from '@/shared/geo';
import { parseTaipeiDateTime, type County } from '@/shared/taiwan';
import { POLITE_DELAY_MS, politeFetchText, sleep } from './http';
import { ParseError, SOURCE_INFO, type FetchContext, type FoundItem, type SourceAdapter } from './types';

// 臺鐵官網遺失物公告。開放資料（data.gov.tw/dataset/15856）已停止更新，所以爬網頁。
export const TRA_LIST_URL = 'https://www.railway.gov.tw/tra-tip-web/tip/tip00E/tipE11/goTE11';
/** page 參數從 0 開始：goTE11?page=0 是第 1 頁 */
export const traPageUrl = (page: number) => (page === 0 ? TRA_LIST_URL : `${TRA_LIST_URL}?page=${page}`);

const HEADERS = ['拾獲日期', '拾獲地點', '物品分類', '物品名稱', '狀態', '保管單位', '服務電話', '物品代號'];
const DAY = 24 * 3600_000;
/** 單次最多翻幾頁（每頁 50 筆、一天約 2～3 頁），避免第一次爬或異常時無止盡 */
export const TRA_MAX_PAGES = 200;

export interface TraPage {
  items: FoundItem[];
  /** 最後一頁的 page 參數值（0-based） */
  lastPage?: number;
}

export function parseTraPage(html: string): TraPage {
  const $ = cheerio.load(html);
  const table = $('table')
    .filter((_, t) => $(t).find('th').first().text().trim() === '拾獲日期')
    .first();
  if (!table.length) throw new ParseError('台鐵頁面找不到遺失物表格');
  const headers = table.find('th').map((_, th) => $(th).text().trim()).get();
  if (HEADERS.some((h, i) => headers[i] !== h)) {
    throw new ParseError(`台鐵表格欄位改變：${headers.join(', ')}`);
  }

  const items: FoundItem[] = [];
  table.find('tr').each((_, tr) => {
    const cells = $(tr).find('td').map((__, td) => $(td).text().replace(/\s+/g, ' ').trim()).get();
    if (cells.length !== HEADERS.length) return;
    const [date, place, category, name, status, keeper, phone, code] = cells;
    if (!code) return;
    // 「車站 : 7190 - 宜蘭」→ 宜蘭；「車上 車次 : 119」→ 沒有車站
    const station = /車站\s*:\s*\d+\s*-\s*(.+)$/.exec(place)?.[1];
    const st = parseTraPlace(place).station;
    items.push({
      sourceId: 'tra',
      externalId: code,
      title: name,
      category,
      foundAt: parseTaipeiDateTime(date),
      placeText: place,
      city: st?.city as County | undefined,
      district: st?.district,
      custodian: keeper ? `臺鐵${keeper}站` : undefined,
      custodianPhone: phone || undefined,
      url: TRA_LIST_URL,
      raw: { date, place, category, name, status, keeper, phone, code, station },
    });
  });

  const lastHref = $('ul.pagination a[aria-label="Latest"]').attr('href');
  const lastPage = lastHref ? Number(/page=(\d+)/.exec(lastHref)?.[1]) : undefined;
  return { items, lastPage: Number.isFinite(lastPage) ? lastPage : undefined };
}

/**
 * 要往回翻到哪一天：
 * - 已經完整爬過 since 之後的資料 → 只補上次最新日期前 1 天之後的（資料可能晚登錄）
 * - 否則（第一次、或有更早的新任務）→ 翻到 since
 */
export function traCutoff(ctx: FetchContext): Date {
  if (ctx.coveredFrom && ctx.lastSeenFoundAt && ctx.coveredFrom.getTime() <= ctx.since.getTime()) {
    return new Date(ctx.lastSeenFoundAt.getTime() - DAY);
  }
  return ctx.since;
}

export function createTraAdapter(deps: { fetchText?: typeof politeFetchText; delayMs?: number } = {}): SourceAdapter {
  const fetchText = deps.fetchText ?? politeFetchText;
  const delayMs = deps.delayMs ?? POLITE_DELAY_MS;
  return {
    id: 'tra',
    ...SOURCE_INFO.tra,
    minIntervalMinutes: 6 * 60,
    async fetchItems(ctx) {
      const cutoff = traCutoff(ctx).getTime();
      const all: FoundItem[] = [];
      for (let page = 0; page < TRA_MAX_PAGES; page++) {
        if (page > 0) await sleep(delayMs);
        const { items, lastPage } = parseTraPage(await fetchText(traPageUrl(page)));
        if (items.length === 0) break;
        all.push(...items);
        const oldest = Math.min(...items.map((i) => i.foundAt?.getTime() ?? Infinity));
        if (oldest < cutoff) break;
        if (lastPage !== undefined && page >= lastPage) break;
      }
      return all;
    },
  };
}

export const traAdapter = createTraAdapter();
