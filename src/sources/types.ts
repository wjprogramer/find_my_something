import type { County } from '@/shared/taiwan';

export const SOURCE_IDS = ['police', 'tra', 'youbike'] as const;
export type SourceId = (typeof SOURCE_IDS)[number];

/** 顯示名稱與手動查詢網址（網頁端用，不必載入 adapter） */
export const SOURCE_INFO: Record<SourceId, { name: string; manualUrl: string }> = {
  police: { name: '警察機關拾得物招領', manualUrl: 'https://data.gov.tw/dataset/7317' },
  tra: { name: '臺鐵遺失物公告', manualUrl: 'https://www.railway.gov.tw/tra-tip-web/tip/tip00E/tipE11/goTE11' },
  youbike: { name: 'YouBike 失物招領', manualUrl: 'https://www.youbike.com.tw/region/main/lostnfound/' },
};

export interface FoundItem {
  sourceId: SourceId;
  /** 來源端唯一鍵 */
  externalId: string;
  /** 物品名稱 */
  title: string;
  description?: string;
  category?: string;
  /** 拾獲時間 */
  foundAt?: Date;
  /** 原始地點文字 */
  placeText?: string;
  city?: County;
  district?: string;
  /** 保管單位 */
  custodian?: string;
  custodianPhone?: string;
  url?: string;
  raw: unknown;
}

export interface FetchContext {
  now: Date;
  /** 進行中任務裡最早的遺失時間：比它早拾獲的不需要 */
  since: Date;
  /** 上次爬到的最新拾獲時間 */
  lastSeenFoundAt?: Date;
  /** 已完整爬過、可信任的最早拾獲時間 */
  coveredFrom?: Date;
}

export interface SourceAdapter {
  id: SourceId;
  name: string;
  /** 兩次爬取的最短間隔 */
  minIntervalMinutes: number;
  /** 使用者手動查詢的頁面 */
  manualUrl: string;
  fetchItems(ctx: FetchContext): Promise<FoundItem[]>;
}

/** 被防護機制擋下（驗證碼、WAF）。不嘗試繞過，改成請使用者手動查詢。 */
export class BlockedError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BlockedError';
  }
}

/** 來源格式和預期不符（改版、欄位消失）。 */
export class ParseError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ParseError';
  }
}
