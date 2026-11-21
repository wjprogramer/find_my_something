# 技術架構（草案）

## 執行環境

**macOS 本機。** Claude CLI 需要在已登入的環境執行，Serverless（如 Vercel）跑不了，所以整套跑在使用者自己的 Mac 上。

## 總覽

```
┌───────────────────────┐        ┌──────────────────────────────┐
│ Next.js (Web + API)   │        │ Worker（短命腳本，跑完就退出）  │
│ - 建立／管理任務        │        │ - 閘門：沒有 active 任務就退出  │
│ - 上傳照片             │        │ - 爬蟲 adapters（每個來源一支） │
│ - 看候選、確認是不是     │        │ - 每日啟動 Claude CLI 判斷     │
│ 需要時才開              │        │ - 新高分候選 → macOS 通知      │
│                       │        │ 由 launchd 定時叫起            │
└──────────┬────────────┘        └───────────────┬──────────────┘
           │        共用 TypeScript 型別與 DB 層      │
           └──────────────► SQLite ◄───────────────┘
                              data/（gitignore）
```

## 通知：macOS 系統通知

判斷跑完後，若有**新的**、達門檻的候選，就發一則 macOS 通知；不用 Email／LINE 等外部服務。

- **工具**：優先用 `terminal-notifier`（Homebrew），可設定點擊後開啟網頁（`-open http://localhost:<port>/tasks/<id>`）；
  沒安裝時退回 `osascript -e 'display notification ...'`（點擊無法開網址）。
- **一次判斷一則彙總**：「有 N 個新候選」，而不是每筆一則。
- **同一候選只通知一次**：DB 記錄已通知狀態。
- **內容不放細節**：通知可能出現在鎖定畫面，只寫任務名稱和候選數，細節到網頁看。
- 需要在「系統設定 → 通知」允許該工具發通知；launchd 以使用者身分（LaunchAgent）執行才能顯示。

## 為什麼是 Next.js

前後端都用 TypeScript、共用型別和 DB schema，對單人自架工具來說最省事。但**爬蟲和排程不放在 Next.js 裡**：
Next.js 的 route handler 是「有請求才執行」，不適合定時工作。所以同一個 repo 分兩個入口：

| 部分 | 職責 | 什麼時候在跑 |
|---|---|---|
| `web`（Next.js App Router） | UI、表單、Server Actions、讀寫 DB | 使用者要看或建任務時才開 |
| `worker`（純 Node 腳本） | 閘門、爬蟲、Claude 判斷 | launchd 定時叫起，做完就退出 |
| `shared` | DB schema、型別、地點／時間工具函式 | — |

初期用單一 package 加一支 `worker` 入口就夠，不需要 monorepo。

## 排程：launchd

用 macOS 的 `launchd`（`~/Library/LaunchAgents/*.plist`）定時執行 worker，不用常駐的 `node-cron`：

- **睡眠補跑**：`StartCalendarInterval` 的排程時間若 Mac 在睡眠，醒來後會補跑一次；常駐行程內的 cron 會直接錯過。
- **沒事就不佔資源**：worker 是短命腳本，沒有 active 任務就立刻退出。
- **環境變數要自己給**：launchd 不會載入 shell 設定檔，plist 裡要寫 `node`、`claude` 的絕對路徑與 `PATH`。
- **log**：`StandardOutPath` / `StandardErrorPath` 寫到 `data/logs/`。
- 提供一支安裝腳本產生 plist（路徑依使用者環境帶入，不寫死在 repo）。

兩個排程：

| 排程 | 頻率（暫定） | 做什麼 |
|---|---|---|
| `crawl` | 每幾小時 | 閘門 → 爬 active 任務勾選的來源 |
| `judge` | 每天一次 | 閘門 → 對新資料跑規則預篩與 Claude 判斷 → 通知 |

## 閘門

每次 worker 被叫起，第一件事是查有沒有 active 任務：

```
active 任務數 == 0  →  直接退出（不爬、不叫 Claude）
active 任務數 > 0   →  只爬這些任務勾選的來源、只判斷這些任務
```

- 爬蟲依「來源」執行：多個任務都看同一個來源時只爬一次。
- 每個來源有自己的最短間隔，由 adapter 宣告；未到間隔就跳過。
- 判斷只處理**上次判斷之後新出現的資料**（增量），不重複判斷舊資料。
- 用 lock 檔避免前一次還沒跑完、下一次又開始。

## 候選技術

| 項目 | 候選 | 備註 |
|---|---|---|
| DB | SQLite + Drizzle ORM | 單機足夠，備份就是一個檔案 |
| 排程 | macOS `launchd` | 見上方 |
| 爬蟲 | `fetch` + `cheerio`；需要 JS 渲染才用 Playwright | 優先找官方 API／開放資料 |
| 地點 | 地圖選點（Leaflet + OpenStreetMap）、地址轉座標（geocoding） | 距離計算用 |
| 判斷 | `claude -p`（headless），JSON 結構化輸出 | 見下方 |

## Claude 判斷流程

1. **規則預篩（不花 token）**：用類別、時間區間、地理距離先把明顯不可能的資料濾掉。
2. **組 prompt**：任務描述（＋照片）＋預篩後的候選清單。
3. **執行 `claude -p`**：
   - **不給任何工具權限**（不能讀檔、不能執行指令、不能上網）。
   - 要求固定 JSON 格式輸出（每筆候選的分數、理由）。
   - 爬到的文字一律視為不可信資料，用明確分隔標示，避免 prompt injection。
4. **驗證輸出**：用 schema 驗證，格式錯就重試或略過，不讓不合格輸出進 DB。
5. **寫回 DB**，網頁上依分數排序顯示；新的高分候選發 macOS 通知。

實作細節：

- 指令：`claude -p --tools "" --strict-mcp-config --setting-sources "" --disable-slash-commands --no-session-persistence --output-format json --json-schema <schema> --system-prompt <prompt>`，
  在空的 `data/claude-sandbox/` 目錄執行，不會讀到任何 CLAUDE.md。不使用 `--bare`（會跳過 keychain，訂閱登入無法使用）。
- 每批最多 120 筆；Claude 回傳不在該批裡的 id 一律忽略。
- 只有全部批次成功才更新任務的 `lastJudgedAt`，失敗的話下次重判。
- 最終分數 = Claude 分數 ×（0.5 + 0.5 × 規則分數）：規則只往下調，同樣的物品距離遠分數較低。

分數的組成見 [matching.md](matching.md)。

## 資料夾規劃（草案）

```
docs/            規劃文件
src/
  app/           Next.js
  worker/        閘門、爬蟲排程、判斷
  sources/       每個資料來源一支 adapter（police / youbike / tra）
  shared/        DB schema、型別、工具函式
scripts/         launchd 安裝／移除腳本
tests/
  fixtures/      存下來的來源頁面樣本（去識別化）
data/            執行期資料：DB、照片、快取、log（gitignore）
```
