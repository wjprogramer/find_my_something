// 手動執行背景工作（平常由 Next.js server 內建的排程自動執行，見 scheduler.ts）。
//   npm run crawl              依各來源最短間隔爬取
//   npm run crawl -- --force   忽略間隔立即爬取
//   npm run judge              Claude 判斷新資料，再對高分候選發 macOS 通知
//   npm run judge -- --no-notify
import { runClaudeCli } from '@/judge/claude';
import { DATA_DIR, openDb } from '@/shared/db/client';
import { ADAPTERS } from '@/sources';
import { crawlJob, judgeJob, type JobDeps } from './jobs';
import { macNotifier } from './notify';

async function main() {
  const [command, ...args] = process.argv.slice(2);
  const deps: JobDeps = {
    db: openDb(),
    adapters: ADAPTERS,
    runClaude: runClaudeCli,
    notifier: args.includes('--no-notify') ? null : macNotifier,
    lockDir: DATA_DIR,
    log: (m) => console.log(`[${new Date().toISOString()}] ${m}`),
  };

  if (command === 'crawl') {
    const r = await crawlJob(deps, { force: args.includes('--force') });
    if (r !== 'locked' && !r.skipped && r.sources.some((s) => s.result === 'error' || s.result === 'blocked')) process.exitCode = 1;
  } else if (command === 'judge') {
    const r = await judgeJob(deps);
    if (r !== 'locked' && !r.skipped && r.tasks.some((t) => t.error)) process.exitCode = 1;
  } else {
    console.error('用法：cli.ts <crawl|judge> [選項]');
    process.exit(2);
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
