// 選用：讓網頁 server 在登入 Mac 時自動啟動、當掉自動重啟（macOS LaunchAgent）。
// 爬蟲與判斷由 server 內建排程執行，所以 server 在跑就會自動工作。
//   npm run build && npm run launchd -- install
//   npm run launchd -- uninstall
//   npm run launchd -- status
// plist 依當下環境產生（node、claude 的絕對路徑），不寫死在 repo。
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const LABEL = 'local.find-my-something.web';
const REPO = path.resolve(import.meta.dirname, '..');
const PLIST = path.join(os.homedir(), 'Library', 'LaunchAgents', `${LABEL}.plist`);

const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const str = (s: string) => `<string>${esc(s)}</string>`;

export interface PlistEnv {
  node: string;
  repo: string;
  dataDir: string;
  claudeBin?: string;
  path: string;
}

export function buildPlist(env: PlistEnv): string {
  const log = path.join(env.dataDir, 'logs', 'web.log');
  const envVars: Record<string, string> = { PATH: env.path, FMS_DATA_DIR: env.dataDir, NODE_ENV: 'production' };
  if (env.claudeBin) envVars.FMS_CLAUDE_BIN = env.claudeBin;
  const args = [env.node, 'node_modules/next/dist/bin/next', 'start', '-H', '127.0.0.1', '-p', '3939'];
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>${str(LABEL)}
  <key>ProgramArguments</key><array>${args.map(str).join('')}</array>
  <key>WorkingDirectory</key>${str(env.repo)}
  <key>EnvironmentVariables</key><dict>${Object.entries(envVars)
    .map(([k, v]) => `<key>${esc(k)}</key>${str(v)}`)
    .join('')}</dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key>${str(log)}
  <key>StandardErrorPath</key>${str(log)}
  <key>ProcessType</key>${str('Interactive')}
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

const launchctl = (args: string[]) => execFileSync('launchctl', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });

function main() {
  const cmd = process.argv[2];
  const domain = `gui/${process.getuid?.() ?? ''}`;

  if (cmd === 'install') {
    if (!fs.existsSync(path.join(REPO, '.next', 'BUILD_ID'))) {
      console.error('請先執行 npm run build');
      process.exit(1);
    }
    const claudeBin = which('claude');
    if (!claudeBin) console.warn('⚠️ 找不到 claude 指令，判斷會失敗。請先安裝並登入 Claude Code。');
    const dataDir = path.resolve(process.env.FMS_DATA_DIR ?? path.join(REPO, 'data'));
    fs.mkdirSync(path.join(dataDir, 'logs'), { recursive: true });
    fs.mkdirSync(path.dirname(PLIST), { recursive: true });
    const dirs = new Set([path.dirname(process.execPath), claudeBin && path.dirname(claudeBin), '/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']);
    try {
      launchctl(['bootout', `${domain}/${LABEL}`]);
    } catch {
      /* 尚未載入 */
    }
    fs.writeFileSync(PLIST, buildPlist({ node: process.execPath, repo: REPO, dataDir, claudeBin, path: [...dirs].filter(Boolean).join(':') }));
    launchctl(['bootstrap', domain, PLIST]);
    console.log(`✓ 已安裝：登入時自動啟動 http://localhost:3939\n  plist：${PLIST}\n  log：${path.join(dataDir, 'logs', 'web.log')}`);
  } else if (cmd === 'uninstall') {
    try {
      launchctl(['bootout', `${domain}/${LABEL}`]);
    } catch {
      /* 未載入 */
    }
    if (fs.existsSync(PLIST)) fs.rmSync(PLIST);
    console.log('✓ 已移除');
  } else if (cmd === 'status') {
    try {
      console.log(`web: ${/state = (\S+)/.exec(launchctl(['print', `${domain}/${LABEL}`]))?.[1] ?? '已載入'}`);
    } catch {
      console.log('web: 未安裝');
    }
  } else {
    console.error('用法：launchd.ts <install|uninstall|status>');
    process.exit(2);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(import.meta.filename)) main();
