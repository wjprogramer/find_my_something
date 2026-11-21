# find_my_something（找東西）

給容易弄丟東西的人的失物追蹤工具。東西不見時建立一個「遺失任務」，系統會定期爬取公開的拾得物公告，
用 Claude 比對有沒有疑似符合的物品，給出信心分數與理由，高分時跳 macOS 通知。任務結束就停止一切爬取與判斷。

目前支援的資料來源：

- 警察機關拾得物招領（政府開放資料，全國）
- 臺鐵遺失物公告
- YouBike 失物招領

> 自架在自己的 Mac 上使用。任務、照片、爬到的資料都只存在本機的 `data/`。

## 需求

- macOS
- Node.js 22 以上
- 已安裝並登入的 [Claude Code](https://claude.com/claude-code) CLI（`claude` 指令）
- 選用：`brew install terminal-notifier`（通知點一下就能開網頁；沒裝會改用系統內建的 `osascript`）

## 安裝與啟動

```bash
npm install
npm run build
npm start            # http://localhost:3939
```

**server 開著就會自動工作**，關掉就全部停止：

| 工作 | 時間 |
|---|---|
| 爬取 | 每 15 分鐘檢查一次，各來源依最短間隔實際抓取（警政每天、台鐵與 YouBike 每 6 小時） |
| Claude 判斷 | 每天 21:00 一次；新建立的任務會立刻判斷 |

Mac 睡眠錯過的判斷，醒來後會補跑。**沒有進行中的任務時，不爬蟲、不啟動 Claude。**

第一次收到通知前，請到「系統設定 → 通知 → terminal-notifier」允許通知（沒允許時會改用系統內建通知，但點擊無法開網頁）。

### 選用：登入 Mac 時自動啟動

```bash
npm run build
npm run launchd -- install     # 登入時自動啟動 server、當掉自動重啟
npm run launchd -- status
npm run launchd -- uninstall
```

log 在 `data/logs/web.log`。

## 手動執行

```bash
npm run dev                 # 開發模式網頁（http://localhost:3939，同樣會啟動排程）
npm run crawl -- --force    # 立即爬取
npm run judge               # 立即判斷
```

## 隱私與安全

- 網頁只綁定 `127.0.0.1`，沒有登入功能，不要對外開放。
- 照片不會送給 Claude，也不會離開本機。
- 爬到的公告內容送給 Claude 判斷時視為不可信資料：Claude 不能使用任何工具、不載入任何設定或 MCP，只回傳固定格式的分數。
- 爬蟲遵守各網站的 robots.txt 與請求間隔；遇到防護機制就停止並提示手動查詢，不嘗試繞過。

## 文件

設計與資料來源調查見 [`docs/`](docs/README.md)。
