import fs from 'node:fs';
import path from 'node:path';

const STALE_MS = 2 * 3600_000;

/** 用 lock 檔避免前一次還沒跑完、下一次又開始。拿不到 lock 回傳 null。 */
export function acquireLock(dir: string, name: string): (() => void) | null {
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, `${name}.lock`);
  try {
    const st = fs.statSync(file);
    if (Date.now() - st.mtimeMs > STALE_MS) fs.rmSync(file, { force: true });
  } catch {
    /* 沒有 lock 檔 */
  }
  try {
    fs.writeFileSync(file, String(process.pid), { flag: 'wx' });
  } catch {
    return null;
  }
  return () => fs.rmSync(file, { force: true });
}
