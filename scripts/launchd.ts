// 安裝／移除 launchd 排程（macOS LaunchAgent）。
//   npm run launchd -- install [--web]   安裝爬蟲與判斷排程；--web 另外常駐網頁
//   npm run launchd -- uninstall
//   npm run launchd -- status
// plist 依當下環境產生（node、claude 的絕對路徑），不寫死在 repo。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LABEL_PREFIX = 'local.find-my-something';
const REPO = path.resolve(import.meta.dirname, '..');
const AGENTS_DIR = path.join(os.homedir(), 'Library', 'LaunchAgents');

export interface JobSpec {
  name: 'crawl' | 'judge' | 'web';
  args: string[];
  /** 每天的這些時間執行（launchd 會在睡眠醒來後補跑錯過的一次） */
  times?: { hour: number; minute: number }[];
  keepAlive?: boolean;
}

export const JOBS: JobSpec[] = [
  {
    name: 'crawl',
    args: ['--import', 'tsx', 'src/worker/cli.ts', 'crawl'],
    times: [
      { hour: 3, minute: 0 },
      { hour: 9, minute: 0 },
      { hour: 15, minute: 0 },
      { hour: 20, minute: 30 },
    ],
  },
  { name: 'judge', args: ['--import', 'tsx', 'src/worker/cli.ts', 'judge'], times: [{ hour: 21, minute: 0 }] },
  { name: 'web', args: ['node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3939'], keepAlive: true },
];

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const str = (s: string) => `<string>${esc(s)}</string>`;

export function buildPlist(
  job: JobSpec,
  env: { node: string; repo: string; dataDir: string; claudeBin?: string; path: string },
): string {
  const label = `${LABEL_PREFIX}.${job.name}`;
  const logs = path.join(env.dataDir, 'logs');
  const envVars: Record<string, string> = { PATH: env.path, FMS_DATA_DIR: env.dataDir };
  if (env.claudeBin) envVars.FMS_CLAUDE_BIN = env.claudeBin;
  const schedule = job.times
    ? `<key>StartCalendarInterval</key><array>${job.times
        .map((t) => `<dict><key>Hour</key><integer>${t.hour}</integer><key>Minute</key><integer>${t.minute}</integer></dict>`)
        .join('')}</array>`
    : '';
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${str(label)}
  <key>ProgramArguments</key><array>${[env.node, ...job.args].map(str).join('')}</array>
  <key>WorkingDirectory</key>${str(env.repo)}
  <key>EnvironmentVariables</key><dict>${Object.entries(envVars)
    .map(([k, v]) => `<key>${esc(k)}</key>${str(v)}`)
    .join('')}</dict>
  ${schedule}
  ${job.keepAlive ? '<key>RunAtLoad</key><true/><key>KeepAlive</key><true/>' : ''}
  <key>StandardOutPath</key>${str(path.join(logs, `${job.name}.log`))}
  <key>StandardErrorPath</key>${str(path.join(logs, `${job.name}.log`))}
  <key>ProcessType</key>${str(job.keepAlive ? 'Interactive' : 'Background')}
</dict>
</plist>
`;
}

function which(bin: string): string | undefined {
  try {
    return execFileSync('/usr/bin/which', [bin], { encoding: 'utf8' }).trim() || undefined;
  } catch {
    return undefined;
  }
}

function main() {
  const [cmd, ...flags] = process.argv.slice(2);
  const uid = String(process.getuid?.() ?? '');
  const jobs = JOBS.filter((j) => j.name !== 'web' || flags.includes('--web') || cmd !== 'install');
  const plistPath = (j: JobSpec) => path.join(AGENTS_DIR, `${LABEL_PREFIX}.${j.name}.plist`);

  if (cmd === 'install') {
    const claudeBin = which('claude');
    if (!claudeBin) console.warn('⚠️ 找不到 claude 指令，判斷排程會失敗。請先安裝並登入 Claude Code。');
    if (flags.includes('--web') && !fs.existsSync(path.join(REPO, '.next', 'BUILD_ID'))) {
      console.error('常駐網頁需要先執行 npm run build');
      process.exit(1);
    }
    const dataDir = path.resolve(process.env.FMS_DATA_DIR ?? path.join(REPO, 'data'));
    fs.mkdirSync(path.join(dataDir, 'logs'), { recursive: true });
    fs.mkdirSync(AGENTS_DIR, { recursive: true });
    const dirs = new Set([path.dirname(process.execPath), claudeBin && path.dirname(claudeBin), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']);
    const env = { node: process.execPath, repo: REPO, dataDir, claudeBin, path: [...dirs].filter(Boolean).join(':') };
    for (const j of jobs) {
      const file = plistPath(j);
      try {
        execFileSync('launchctl', ['bootout', `gui/${uid}/${LABEL_PREFIX}.${j.name}`], { stdio: 'ignore' });
      } catch {
        /* 尚未載入 */
      }
      fs.writeFileSync(file, buildPlist(j, env));
      execFileSync('launchctl', ['bootstrap', `gui/${uid}`, file]);
      console.log(`✓ ${j.name} → ${file}`);
    }
    console.log(`log：${path.join(dataDir, 'logs')}`);
  } else if (cmd === 'uninstall') {
    for (const j of JOBS) {
      try {
        execFileSync('launchctl', ['bootout', `gui/${uid}/${LABEL_PREFIX}.${j.name}`], { stdio: 'ignore' });
      } catch {
        /* 未載入 */
      }
      if (fs.existsSync(plistPath(j))) {
        fs.rmSync(plistPath(j));
        console.log(`✓ 移除 ${j.name}`);
      }
    }
  } else if (cmd === 'status') {
    for (const j of JOBS) {
      let state = '未安裝';
      try {
        const out = execFileSync('launchctl', ['print', `gui/${uid}/${LABEL_PREFIX}.${j.name}`], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        });
        state = /state = (\S+)/.exec(out)?.[1] ?? '已載入';
      } catch {
        /* 未載入 */
      }
      console.log(`${j.name}: ${state}`);
    }
  } else {
    console.error('用法：launchd.ts <install [--web]|uninstall|status>');
    process.exit(2);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) main();
