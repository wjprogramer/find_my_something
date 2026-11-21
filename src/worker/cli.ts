// Worker 入口：由 launchd 定時執行，做完就退出。
//   npm run crawl            依各來源最短間隔爬取
//   npm run crawl -- --force 忽略間隔立即爬取
import { DATA_DIR, openDb } from '@/shared/db/client';
import { ADAPTERS } from '@/sources';
import { runCrawl } from './crawl';
import { acquireLock } from './lock';

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (command !== 'crawl') {
    console.error('用法：cli.ts crawl [--force]');
    process.exit(2);
  }
  const release = acquireLock(DATA_DIR, 'crawl');
  if (!release) {
    console.log('上一次爬取還在執行，略過。');
    return;
  }
  try {
    const log = (m: string) => console.log(`[${new Date().toISOString()}] ${m}`);
    const report = await runCrawl({ db: openDb(), adapters: ADAPTERS, force: args.includes('--force'), log });
    if (!report.skipped && report.sources.some((s) => s.result === 'error' || s.result === 'blocked')) {
      process.exitCode = 1;
    }
  } finally {
    release();
  }
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
