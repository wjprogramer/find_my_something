// 執行期設定，皆可用環境變數覆寫。

/** 網頁固定 port，通知點擊後開這個網址 */
export const WEB_PORT = Number(process.env.FMS_WEB_PORT ?? 3939);
export const WEB_URL = process.env.FMS_WEB_URL ?? `http://localhost:${WEB_PORT}`;

/** 判斷用的模型（claude CLI 的 --model） */
export const CLAUDE_MODEL = process.env.FMS_CLAUDE_MODEL ?? 'sonnet';
/** claude 執行檔路徑（launchd 環境沒有 shell PATH，安裝腳本會寫入絕對路徑） */
export const CLAUDE_BIN = process.env.FMS_CLAUDE_BIN ?? 'claude';

/** 新任務預設幾天後自動結束 */
export const DEFAULT_EXPIRES_DAYS = 30;

/** 分數門檻 */
export const SCORE = {
  /** 達到就發通知、標成 high */
  notify: 0.7,
  /** medium 下限 */
  medium: 0.4,
  /** 低於這個分數網頁上不顯示 */
  hide: 0.3,
} as const;
