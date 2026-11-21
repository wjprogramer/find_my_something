# find_my_something

給常常弄丟東西的人的「失物追蹤」工具：建立一個遺失任務後，系統定期爬公開的拾得物公告（警政、台鐵、YouBike 等），
再用 Claude CLI 判斷有沒有疑似符合的物品，並附上信心分數。任務結束後，爬蟲與判斷就全部停止。

詳見 [`docs/`](docs/README.md)。

## 現況

執行環境為 macOS 本機。排程內建在 Next.js server（`src/instrumentation.ts` → `src/worker/scheduler.ts`），server 開著才工作；launchd 只用來選擇性地讓 server 開機自動啟動。

- 已完成：三個資料來源 adapter、閘門、server 內建排程、任務管理網頁、Claude 判斷、macOS 通知、launchd（server 自動啟動）。
- 地點辨識：`src/shared/geo.ts`（區名、臺鐵站名、車次、路線），對照表 `npm run update-geo` 產生。

## 指令

```bash
npm run dev            # Next.js 開發伺服器
npm test               # vitest
npm run typecheck      # next typegen + tsc
npx eslint .
npm run build && npm start  # 正式模式（127.0.0.1:3939）
npm run crawl          # 爬取（沒有進行中任務會直接結束）
npm run crawl -- --force   # 忽略各來源最短間隔
npm run judge          # Claude 判斷 + 通知（--no-notify 不發通知）
npm run launchd -- install | uninstall | status   # 選用：登入時自動啟動 server
npm run db:generate    # 改 schema 後產生 migration（drizzle/）
npm run update-geo     # 重新產生臺鐵車站與行政區對照表（src/shared/data/）
```

`FMS_DATA_DIR` 可指定資料目錄（預設 `./data`），測試或試跑時指到暫存目錄，避免動到正式資料。
其他設定見 `src/shared/config.ts`（port、模型、分數門檻、預設到期天數）。

試跑 `npm run judge`、`npm start`、`npm run dev` 都會真的呼叫 Claude（耗用額度）並可能跳出 macOS 通知；只驗證流程時用 `FMS_CLAUDE_BIN` 指向假的 claude 腳本、`FMS_DATA_DIR` 指向暫存目錄，或 `FMS_SCHEDULER=off`。`npm run launchd -- install` 會修改使用者的 LaunchAgents，都要先徵得使用者同意。

## 結構

- `src/app/`：Next.js（App Router）
- `src/sources/`：每個來源一支 adapter，解析函式是純函式、可單獨測試
- `src/instrumentation.ts`：server 啟動時開始排程
- `src/worker/`：`scheduler.ts`、`jobs.ts`（lock＋執行紀錄）、`gate.ts`（閘門）、`crawl.ts`、`judge.ts`、`notify.ts`、`cli.ts`（手動執行）
- `src/judge/`：規則預篩、prompt、Claude CLI 呼叫（無工具、JSON schema 輸出）
- `scripts/launchd.ts`：選用，產生 LaunchAgent 讓 server 登入時自動啟動
- `src/shared/`：DB（Drizzle + better-sqlite3）、任務操作、照片、台灣行政區工具
- `tests/`：fixture 一律手寫虛構資料，不存真實爬下來的頁面

## Next.js

@AGENTS.md

## 規則

- Git commit：@.claude/rules/git-commit.md
- 這是**公開 repo**：文件、程式碼、範例、測試 fixture 都不可放任何個人資料；範例一律用虛構資料。
- 爬下來的資料、使用者建立的任務、上傳的照片都放在 `data/`（已 gitignore），永不進版控。
- 送進 Claude CLI 的爬蟲資料一律視為**不可信輸入**（可能含 prompt injection）：判斷流程不給 Claude 任何工具權限，只收結構化輸出。

## 第三方 skill

- `design-taste-frontend`（Leonxlnx/taste-skill）已安裝在 `.claude/skills/`，版本鎖在 `skills-lock.json`，目錄本身不進版控。
  - 它的 frontmatter 自帶 **Stop hook**（`scripts/gate.mjs`），skill 被叫用後，Claude 結束回合前會先跑 headless Chrome 檢查頁面，可能擋下結束。
  - 它的定位是「公司形象／行銷網站」，本專案主要是表單＋清單型的工具介面，只在做 landing page 或需要視覺打磨時才用。
