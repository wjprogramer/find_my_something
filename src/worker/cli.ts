// Worker 入口：由 launchd 定時執行，做完就退出。
//   npm run crawl              依各來源最短間隔爬取
//   npm run crawl -- --force   忽略間隔立即爬取
//   npm run judge              Claude 判斷新資料，再對高分候選發 macOS 通知
//   npm run judge -- --no-notify
import { runClaudeCli } from '@/judge/claude';
import { DATA_DIR, openDb } from '@/shared/db/client';
import { ADAPTERS } from '@/sources';
import { runCrawl } from './crawl';
import { runJudge } from './judge';
import { acquireLock } from './lock';
import { macNotifier, notifyNewCandidates } from './notify';

const log = (m: string) => console.log(`[${new Date().toISOString()}] ${m}`);

async function crawl(args: string[]) {
  const report = await runCrawl({ db: openDb(), adapters: ADAPTERS, force: args.includes('--force'), log });
  return !report.skipped && report.sources.some((s) => s.result === 'error' || s.result === 'blocked');
}

async function judge(args: string[]) {
  const db = openDb();
  const report = await runJudge({ db, runClaude: runClaudeCli, log });
  if (report.skipped) return false;
  if (!args.includes('--no-notify')) {
    const sent = await notifyNewCandidates(db, macNotifier);
    log(`發出 ${sent} 則通知`);
  }
  return report.tasks.some((t) => t.error);
}

const COMMANDS: Record<string, (args: string[]) => Promise<boolean>> = { crawl, judge };

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const fn = COMMANDS[command];
  if (!fn) {
    console.error(`用法：cli.ts <${Object.keys(COMMANDS).join('|')}> [選項]`);
    process.exit(2);
  }
  const release = acquireLock(DATA_DIR, command);
  if (!release) {
    log(`上一次 ${command} 還在執行，略過。`);
    return;
  }
  try {
    if (await fn(args)) process.exitCode = 1;
  } finally {
    release();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
