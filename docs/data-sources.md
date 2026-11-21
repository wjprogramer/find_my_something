# 資料來源（候選）

> 以下都是**待調查**的候選。每個來源實作前要先確認：資料格式、更新頻率、
> 有沒有官方 API／開放資料、使用條款與 robots.txt、有沒有驗證碼或登入。

## 第一批（確定要做）

| 來源 | 涵蓋範圍 | 待確認 |
|---|---|---|
| 警政（各警察機關拾得物招領公告） | 全國，民眾送到派出所的拾得物 | 有無全國統一查詢或開放資料、各縣市是否各自公告、欄位內容（物品、拾得時間、受理單位） |
| 台鐵 | 車站、列車上遺失 | 查詢介面形式、是否有驗證碼、保管時間 |
| YouBike | 車籃、站點附近遺失 | 公告形式（網頁表格／圖片／PDF）、更新頻率、各縣市是否分開 |

## 之後可考慮

- 台北捷運、桃園捷運、高雄捷運、台中捷運
- 高鐵
- 機場
- 公車業者、計程車車隊
- 各大型商場、車站商場

## Adapter 介面（草案）

每個來源一支 adapter，輸出統一格式：

```ts
interface SourceAdapter {
  id: string;                    // 例 'tra'
  name: string;                  // 顯示名稱
  intervalMinutes: number;       // 建議爬取間隔
  coverage?: Region[];           // 涵蓋地區，用來依任務地點自動推薦
  fetchItems(since?: Date): Promise<FoundItem[]>;
}

interface FoundItem {
  sourceId: string;
  externalId: string;            // 來源端的編號，用來去重
  title: string;                 // 物品名稱
  description?: string;
  category?: string;
  foundAt?: Date;                // 拾得時間
  foundPlace?: string;           // 拾得地點（文字）
  custodian?: string;            // 保管單位（去哪裡領）
  location?: { lat: number; lng: number }; // geocoding 後
  imageUrls?: string[];
  url?: string;                  // 原始公告連結
  fetchedAt: Date;
}
```

## 爬蟲原則

- 優先使用官方 API／開放資料，其次才解析網頁。
- 低頻率、加隨機延遲、設定可辨識但不含個資的 User-Agent。
- 有快取：同一頁短時間內不重抓。
- **不繞過**驗證碼、登入或任何存取限制；遇到就把該來源標成「需手動查詢」，提供連結給使用者。
- 原始頁面樣本存成測試 fixture 時要去識別化（公告裡可能有拾得人或失主資訊）。
- 來源改版是常態：adapter 失敗要記錄並提醒，而不是默默回傳空結果。
