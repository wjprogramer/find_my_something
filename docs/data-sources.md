# 資料來源

> 調查日期：2026-11-21。來源格式隨時可能改版，adapter 要能偵測異常並告警。

## 總表

| 來源 | 取得方式 | 範圍 | 唯一鍵 | 建議頻率 |
|---|---|---|---|---|
| 警政 | 開放資料 CSV（每日更新） | 全國警察機關，近 6 個月 | `OP_AC_RCNO` 收據編號 | 每天 1 次 |
| 台鐵 | 官網遺失物公告頁（HTML 分頁） | 台鐵車站與列車 | 物品代號 | 每 6 小時 |
| YouBike | 官網失物招領頁（`__NEXT_DATA__` JSON） | 全國 YouBike 服務區 | `lost_id` | 每 6 小時 |

## 警政：警察機關失物招領網路公告

- 資料集：[data.gov.tw/dataset/7317](https://data.gov.tw/dataset/7317)（警政署，政府資料開放授權條款第 1 版）
- 下載：`https://opdadm.moi.gov.tw/api/v1/no-auth/resource/api/dataset/E1060AE4-ACCE-4960-9EDC-EF52681B9570/resource/63D427C8-CC6E-4940-9F49-40A07DEA121F/download`
- 格式：CSV、UTF-8 with BOM，約 29MB、約 9 萬筆（完成招領程序後 6 個月內的資料）。
- 欄位：

| 欄位 | 意義 | 備註 |
|---|---|---|
| `OP_AC_RCNO` | 收據編號 | 唯一 |
| `OP_AC_UNIT_NM1` / `NM2` / `NM3` | 受理警局／分局／派出所 | 含航空警察局、鐵路警察局 |
| `OP_PU_DATE` | 拾得日期時間 | 字串含單引號：`'202611201530'`（`yyyyMMddHHmm`） |
| `OP_PU_PLACE` | 拾得地點 | **一律以縣市開頭**（例：`臺北市士林區…`），可解析到鄉鎮市區 |
| `OP_AN_CONTENT` | 公告內容 | 約 98.5% 符合 `拾得人拾獲：<物品>，請失主…`；其餘是飯店、百貨的批次清冊 |

- 注意事項：
  - 第 2 列是中文欄位名稱，要跳過；BOM 可能出現在檔頭之外的位置，解析時要清掉。
  - 有少量錯誤日期（例如 2113 年），要過濾。
  - 資料落後幾天：最近 2～3 天的筆數明顯偏少，會陸續補進來，所以每次都要重新比對整份，不能只抓「今天」。
  - 物品描述很簡短（例：`皮夾/錢包1個`、`新臺幣若干元`），通常沒有顏色、品牌。

## 台鐵：遺失物公告

- 開放資料 [data.gov.tw/dataset/15856](https://data.gov.tw/dataset/15856) **已停止更新**（最新一筆是 2023-07），不使用。
- 改用官網：`https://www.railway.gov.tw/tra-tip-web/tip/tip00E/tipE11/goTE11?page=<n>`
  - 伺服器端渲染的 HTML 表格，每頁 50 筆，**新的在前**。總共約 840 頁（約 4 萬筆）。
  - 一天約 2～3 頁新資料，增量爬取只要往後翻到「拾獲日期早於上次已見的最新日期再往前 1 天」為止。
  - 沒有驗證碼；robots.txt 不存在。
  - 表單查詢（POST `/query`）需要 CSRF token，且日期條件實測無效，所以只用 GET 分頁。
- 欄位：拾獲日期（只有日期）、拾獲地點（`車站 : 7190 - 宜蘭` 或 `車上 車次 : 119`）、物品分類（3C／一般物品／現金／證件／貴重品／其他特殊物品／變賣品）、物品名稱、狀態、保管單位、服務電話、物品代號（例：`7190-026-86852`）。
- 注意事項：
  - 物品名稱可能含**部分遮罩的姓名**（證件類，例：`身分證(王O明)`）。存成測試 fixture 時必須改成虛構資料。
  - 地點是車站代碼或車次，要對照車站座標，車次則只能用保管站或起訖站推估。

## YouBike：失物招領

- 頁面：`https://www.youbike.com.tw/region/main/lostnfound/`
  - Next.js 頁面，**所有縣市的資料都在 `<script id="__NEXT_DATA__">` 裡**：`props.pageProps.lostThingsResponse.retVal`（調查當下 536 筆）。
  - 物品分類在 `props.pageProps.lostClassResponse.retVal`。
  - 一次 GET 就能拿到全部，不必呼叫 API。
  - robots.txt：允許全部，`Crawl-delay: 5`。
  - 前面有 Imperva（Incapsula）防護，目前一般 GET 可取得；若被擋，就標記「需手動查詢」，不嘗試繞過。
- 欄位：`lost_id`（唯一，例：`YB20261121101047`）、`name`（物品）、`lost_place`（自由文字：站名或地址）、`lost_date`、`lost_class_name`、`area_code`（服務區代碼）、`service_center_name`、`status`、`created_at`、`updated_at`。
- 注意事項：
  - `area_code` 對照縣市見 `src/sources/youbike.ts`。
  - `lost_place` 不一定是站名，地點解析只能做到縣市層級，細節交給 Claude 判斷。

## 地點與距離

對照表由 `npm run update-geo` 從開放資料產生（`src/shared/data/`）：

- `tra-stations.json`：[臺鐵車站基本資料集](https://data.gov.tw/dataset/33425)，246 站，含地址與 GPS。
- `districts.json`：從警政拾得物地址統計出的「縣市 → 鄉鎮市區」。

| 來源 | 可得到的地點 |
|---|---|
| 警政 | 縣市＋鄉鎮市區（從 `OP_PU_PLACE` 解析） |
| 台鐵 | 車站（站碼 → 縣市、區、GPS）；車上拾獲則有車次 |
| YouBike | 縣市（`area_code` 或地址）＋自由文字 |

任務的地點與描述是自由文字，會辨識：

- 行政區：「中和」「板橋區」「臺南市東區」（全台重複的區名要帶縣市；後面接「路／街」的不算，例如「中和路」）
- 臺鐵車站：有鐵路語境（臺鐵、火車、車次…）或寫成「X站／X火車站」時
- 車次：「141 車次」「自強號 123 次」
- 路線：依出現順序連接各站；拾得站到路線的直線距離 ≤ 5km 視為沿線

地點分數見 `src/judge/prefilter.ts`：同一班車（日期相符）、同一站、同區為 1；沿線站 0.9；同縣市 0.7；未知 0.5；對不上 0.2。
細緻的判斷（例如地址是否就在遺失地點旁邊）交給 Claude 讀文字。

## 評估過但未自動爬取的來源

任務內容提到這些業者時，任務頁會顯示「也請手動查詢」的連結（`src/shared/manual-sources.ts`）。

| 來源 | 狀況 |
|---|---|
| 新北捷運（環狀線、輕軌、三鶯線） | 官網有[遺失物查詢](https://www.ntmetro.com.tw/missing/)（HTML 表格、可依線別篩選），但 robots.txt 不允許爬取 `/missing/`，也沒有開放資料 |
| 臺北捷運 | [遺失物查詢](https://web.metro.taipei/losequery2019/metrostation)是前端 App，資料走內部 API（需 XSRF token），沒有公開 API 文件 |
| 桃園捷運 | 找不到線上遺失物查詢 |
| 公車、計程車 | 各業者分散，多為電話協尋 |

## Adapter 介面

```ts
interface SourceAdapter {
  id: 'police' | 'tra' | 'youbike';
  name: string;
  minIntervalMinutes: number;
  fetchItems(ctx: { lastSeen?: Date }): Promise<FoundItem[]>;
}

interface FoundItem {
  sourceId: string;
  externalId: string;      // 來源端唯一鍵
  title: string;           // 物品名稱
  description?: string;
  category?: string;
  foundAt?: Date;
  placeText?: string;      // 原始地點文字
  city?: string;           // 解析出的縣市
  district?: string;       // 解析出的鄉鎮市區
  custodian?: string;      // 保管單位
  custodianPhone?: string;
  url?: string;
  raw: unknown;            // 原始資料，供除錯
}
```

## 爬蟲原則

- 優先使用開放資料，其次才解析網頁。
- 低頻率；同一來源連續請求間隔 ≥ 5 秒；User-Agent 用專案名稱，不含個資。
- **不繞過**驗證碼、登入或防護機制；遇到就把該來源標成「需手動查詢」並附連結。
- 測試 fixture 一律用**虛構資料**，不存真實爬下來的頁面（含部分遮罩姓名等個資）。
- 來源改版是常態：解析結果為 0 筆或欄位缺漏時要記錄錯誤，不能默默回傳空結果。
