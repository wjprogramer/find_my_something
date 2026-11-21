# find_my_something

給常常弄丟東西的人的「失物追蹤」工具：建立一個遺失任務後，系統定期爬公開的拾得物公告（警政、台鐵、YouBike 等），
再用 Claude CLI 判斷有沒有疑似符合的物品，並附上信心分數。任務結束後，爬蟲與判斷就全部停止。

詳見 [`docs/`](docs/README.md)。

## 現況

執行環境為 macOS 本機（launchd 排程、macOS 系統通知）。

- 已完成：三個資料來源 adapter（警政、台鐵、YouBike）、DB schema、爬蟲 worker 與閘門。
- 未完成：任務管理 UI、Claude 判斷流程、macOS 通知、launchd 安裝腳本。

## 指令

```bash
npm run dev            # Next.js 開發伺服器
npm test               # vitest
npm run typecheck      # next typegen + tsc
npx eslint .
npm run crawl          # 爬取（沒有進行中任務會直接結束）
npm run crawl -- --force   # 忽略各來源最短間隔
npm run db:generate    # 改 schema 後產生 migration（drizzle/）
```

`FMS_DATA_DIR` 可指定資料目錄（預設 `./data`），測試或試跑時指到暫存目錄，避免動到正式資料。

## 結構

- `src/app/`：Next.js（App Router）
- `src/sources/`：每個來源一支 adapter，解析函式是純函式、可單獨測試
- `src/worker/`：`cli.ts`（launchd 進入點）、`gate.ts`（閘門）、`crawl.ts`
- `src/shared/`：DB（Drizzle + better-sqlite3）、台灣行政區工具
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
