# 技術架構

## 執行環境

**macOS 本機。** Claude CLI 需要在已登入的環境執行，Serverless（如 Vercel）跑不了，所以整套跑在使用者自己的 Mac 上。

## 總覽

```
┌─────────────────────────────────────────────────────────┐
│ Next.js server（127.0.0.1:3939）                          │
│                                                         │
│  網頁 + Server Actions          內建排程（instrumentation） │
│  - 建立／管理任務                 - 每 15 分鐘 tick          │
│  - 上傳照片                      - 閘門：沒有進行中任務就不做事 │
│  - 看候選、確認是不是  ──建立任務─▶ - 爬蟲 adapters            │
│                        立刻 kick  - Claude CLI 判斷 → 通知   │
└───────────────────────────┬─────────────────────────────┘
                            ▼
                 SQLite（data/，gitignore）
```

**server 開著才會工作，關掉就全部停止。** 要開機自動啟動，可選擇用 launchd 讓 server 常駐（見下方）。
CLI（`npm run crawl` / `npm run judge`）走同一套邏輯，方便手動執行或除錯。

## 通知：macOS 系統通知

判斷跑完後，若有**新的**、達門檻的候選，就發一則 macOS 通知；不用 Email／LINE 等外部服務。

- **工具**：優先用 `terminal-notifier`（Homebrew），點擊後開啟該任務網頁；
  沒安裝或沒有通知權限時退回 `osascript`（點擊無法開網址）。
- **一次判斷一則彙總**：「有 N 個新候選」，而不是每筆一則。
- **同一候選只通知一次**：DB 記錄已通知狀態；通知失敗不影響判斷，下次判斷後再試。
- **內容不放細節**：通知可能出現在鎖定畫面，只寫任務名稱和候選數，細節到網頁看。
- 第一次使用需要在「系統設定 → 通知 → terminal-notifier」允許通知。

## 為什麼是 Next.js

前後端都用 TypeScript、共用型別和 DB schema，對單人自架工具來說最省事。
排程放在同一個 server process 裡（`src/instrumentation.ts` 的 `register()` 在 server 啟動時呼叫一次），
不需要另外管理 worker 行程。

| 部分 | 職責 |
|---|---|
| `src/app/` | UI、表單、Server Actions |
| `src/worker/` | 閘門、爬蟲、判斷、通知、排程（`scheduler.ts`）、CLI |
| `src/shared/` | DB schema、型別、任務操作、地點／時間工具函式 |

## 排程：server 內建

`register()` 必須在 server 開始接受請求前結束，所以排程在背景跑、不 await。

| 工作 | 什麼時候跑 |
|---|---|
| 爬取 | 每次 tick（15 分鐘）都檢查；各來源依自己的最短間隔決定要不要真的抓（警政 20 小時、台鐵與 YouBike 6 小時）。新任務需要更早的資料時不受間隔限制 |
| 判斷 | 每天 21:00 之後跑一次；有從沒判斷過的新任務時立刻跑 |

- **建立任務後立刻 kick**：不等下一次 tick，背景馬上爬取並判斷，通常幾分鐘內就有結果。
- **睡眠補跑**：Mac 睡眠時 timer 暫停，醒來後下一次 tick 會補上錯過的 21:00 判斷（依 `job_runs` 的最後執行時間判斷）。
- **不重複執行**：lock 檔（`data/*.lock`）讓 server 排程與手動 CLI 不會同時跑。
- `FMS_SCHEDULER=off` 可關閉內建排程。
- `next build` 時不啟動。

### 選用：開機自動啟動 server（launchd）

`npm run launchd -- install` 會在 `~/Library/LaunchAgents/` 安裝一個 LaunchAgent，登入時啟動 `next start`、當掉自動重啟。
launchd 不會載入 shell 設定檔，所以 plist 裡寫入 `node`、`claude` 的絕對路徑與 `PATH`，由安裝腳本依當下環境產生、不寫死在 repo。

## 閘門

每次爬取或判斷，第一件事是查有沒有 active 任務：

```
active 任務數 == 0  →  直接結束（不爬、不叫 Claude）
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
| 排程 | server 內建（`instrumentation.ts` + setInterval） | 見上方 |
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
scripts/         launchd 安裝／移除腳本（選用：開機自動啟動 server）
tests/
  fixtures/      存下來的來源頁面樣本（去識別化）
data/            執行期資料：DB、照片、快取、log（gitignore）
```
