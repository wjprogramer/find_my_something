# 技術架構（草案）

## 總覽

```
┌───────────────────────┐        ┌──────────────────────────────┐
│ Next.js (Web + API)   │        │ Worker（常駐 Node 行程）       │
│ - 建立／管理任務        │        │ - 排程：只處理 active 任務     │
│ - 上傳照片             │        │ - 爬蟲 adapters（每個來源一支） │
│ - 看候選、確認是不是     │        │ - 每日啟動 Claude CLI 判斷     │
└──────────┬────────────┘        │ - 發送通知                    │
           │                     └───────────────┬──────────────┘
           │        共用 TypeScript 型別與 DB 層      │
           └──────────────► SQLite ◄───────────────┘
                              data/（gitignore）
```

## 為什麼是 Next.js

前後端都用 TypeScript、共用型別和 DB schema，對單人自架工具來說最省事。但**爬蟲和排程不放在 Next.js 裡**：

- Next.js 的 route handler 是「有請求才執行」，不適合長時間爬蟲或定時工作。
- Claude CLI 是本機指令，需要在已登入的環境執行，Serverless（如 Vercel）跑不了。

所以拆成兩個行程、同一個 repo：

| 部分 | 職責 |
|---|---|
| `web`（Next.js App Router） | UI、表單、Server Actions／API、讀寫 DB |
| `worker`（純 Node） | 排程、爬蟲、Claude 判斷、通知 |
| `shared` | DB schema、型別、地點／時間工具函式 |

可以是 monorepo（pnpm workspace），也可以單一 package 加一支 `worker` 入口，初期後者就夠。

## 候選技術

| 項目 | 候選 | 備註 |
|---|---|---|
| DB | SQLite + Drizzle ORM | 單機足夠，備份就是一個檔案 |
| 排程 | worker 內 `node-cron`，或 macOS `launchd` / Linux `systemd timer` | 見下方「排程閘門」 |
| 爬蟲 | `fetch` + `cheerio`；需要 JS 渲染才用 Playwright | 優先找官方 API／開放資料 |
| 地點 | 地圖選點（Leaflet + OpenStreetMap）、地址轉座標（geocoding） | 距離計算用 |
| 判斷 | `claude -p`（headless），JSON 結構化輸出 | 見下方「Claude 判斷流程」 |
| 通知 | 待定：Email / Telegram bot / LINE Messaging API / ntfy | 見 open-questions |

## 排程閘門

每次排程觸發時，第一件事是查有沒有 active 任務：

```
active 任務數 == 0  →  直接結束（不爬、不叫 Claude）
active 任務數 > 0   →  只爬這些任務勾選的來源、只判斷這些任務
```

- 爬蟲依「來源」而不是「任務」執行：多個任務都看同一個來源時只爬一次。
- 每個來源有自己的頻率（例：每 6 小時、每天一次），由 adapter 宣告。
- 判斷只處理**上次判斷之後新出現的資料**（增量），不重複判斷舊資料。

## Claude 判斷流程

1. **規則預篩（不花 token）**：用類別、時間區間、地理距離先把明顯不可能的資料濾掉。
2. **組 prompt**：任務描述（＋照片）＋預篩後的候選清單。
3. **執行 `claude -p`**：
   - **不給任何工具權限**（不能讀檔、不能執行指令、不能上網）。
   - 要求固定 JSON 格式輸出（每筆候選的分數、理由）。
   - 爬到的文字一律視為不可信資料，用明確分隔標示，避免 prompt injection。
4. **驗證輸出**：用 schema 驗證，格式錯就重試或略過，不讓不合格輸出進 DB。
5. **寫回 DB**，高分的發通知。

分數的組成見 [matching.md](matching.md)。

## 資料夾規劃（草案）

```
docs/            規劃文件
src/
  app/           Next.js
  worker/        排程、判斷、通知
  sources/       每個資料來源一支 adapter
  shared/        DB schema、型別、工具函式
tests/
  fixtures/      存下來的來源頁面樣本（去識別化）
data/            執行期資料（gitignore）
```
