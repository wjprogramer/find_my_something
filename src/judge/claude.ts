// 以 headless 模式呼叫 Claude CLI。
// 爬蟲資料是不可信輸入，所以：不給任何工具、不載入 MCP / 設定檔 / skills、
// 在空的工作目錄執行（不讀到任何 CLAUDE.md）、不保存 session，只收 JSON schema 驗證過的輸出。
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { CLAUDE_BIN, CLAUDE_MODEL } from '@/shared/config';
import { DATA_DIR } from '@/shared/db/client';
import { OUTPUT_SCHEMA, SYSTEM_PROMPT } from './prompt';

export const judgeOutputSchema = z.object({
  candidates: z.array(
    z.object({
      itemId: z.string(),
      score: z.number().min(0).max(1),
      reasons: z.array(z.string()),
      concerns: z.array(z.string()),
    }),
  ),
});
export type JudgeOutput = z.infer<typeof judgeOutputSchema>;

/** 方便測試替換 */
export type RunClaude = (prompt: string) => Promise<JudgeOutput>;

export function claudeArgs(model = CLAUDE_MODEL): string[] {
  return [
    '-p',
    '--tools', '',
    '--strict-mcp-config',
    '--setting-sources', '',
    '--disable-slash-commands',
    '--no-session-persistence',
    '--output-format', 'json',
    '--model', model,
    '--json-schema', JSON.stringify(OUTPUT_SCHEMA),
    '--system-prompt', SYSTEM_PROMPT,
  ];
}

/** 解析 `--output-format json` 的結果 */
export function parseClaudeResult(stdout: string): JudgeOutput {
  let res: { is_error?: boolean; result?: string; structured_output?: unknown; subtype?: string };
  try {
    res = JSON.parse(stdout);
  } catch {
    throw new Error(`Claude 輸出不是 JSON：${stdout.slice(0, 200)}`);
  }
  if (res.is_error) throw new Error(`Claude 回報錯誤（${res.subtype ?? 'unknown'}）：${String(res.result).slice(0, 300)}`);
  const parsed = judgeOutputSchema.safeParse(res.structured_output);
  if (!parsed.success) throw new Error(`Claude 輸出不符合 schema：${parsed.error.message.slice(0, 300)}`);
  return parsed.data;
}

export const runClaudeCli: RunClaude = (prompt) => {
  const cwd = path.join(DATA_DIR, 'claude-sandbox');
  fs.mkdirSync(cwd, { recursive: true });
  return new Promise((resolve, reject) => {
    const child = spawn(CLAUDE_BIN, claudeArgs(), { cwd, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    const timer = setTimeout(() => {
      child.kill('SIGKILL');
      reject(new Error('Claude 執行超過 10 分鐘'));
    }, 10 * 60_000);
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (err += d));
    child.on('error', (e) => {
      clearTimeout(timer);
      reject(new Error(`無法執行 ${CLAUDE_BIN}：${e.message}`));
    });
    child.on('close', (code) => {
      clearTimeout(timer);
      if (code !== 0 && !out) return reject(new Error(`claude 結束碼 ${code}：${err.slice(0, 300)}`));
      try {
        resolve(parseClaudeResult(out));
      } catch (e) {
        reject(e);
      }
    });
    child.stdin.end(prompt);
  });
};
