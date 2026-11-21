# find_my_something

給常常弄丟東西的人的「失物追蹤」工具：建立一個遺失任務後，系統定期爬公開的拾得物公告（警政、台鐵、YouBike 等），
再用 Claude CLI 判斷有沒有疑似符合的物品，並附上信心分數。任務結束後，爬蟲與判斷就全部停止。

詳見 [`docs/`](docs/README.md)。

## 現況

規劃階段，只有文件，尚未開始寫程式。執行環境為 macOS 本機（launchd 排程、macOS 系統通知）。

## 規則

- Git commit：@.claude/rules/git-commit.md
- 這是**公開 repo**：文件、程式碼、範例、測試 fixture 都不可放任何個人資料；範例一律用虛構資料。
- 爬下來的資料、使用者建立的任務、上傳的照片都放在 `data/`（已 gitignore），永不進版控。
- 送進 Claude CLI 的爬蟲資料一律視為**不可信輸入**（可能含 prompt injection）：判斷流程不給 Claude 任何工具權限，只收結構化輸出。

## 第三方 skill

- `design-taste-frontend`（Leonxlnx/taste-skill）已安裝在 `.claude/skills/`，版本鎖在 `skills-lock.json`，目錄本身不進版控。
  - 它的 frontmatter 自帶 **Stop hook**（`scripts/gate.mjs`），skill 被叫用後，Claude 結束回合前會先跑 headless Chrome 檢查頁面，可能擋下結束。
  - 它的定位是「公司形象／行銷網站」，本專案主要是表單＋清單型的工具介面，只在做 landing page 或需要視覺打磨時才用。
