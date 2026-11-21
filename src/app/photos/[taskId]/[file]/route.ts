import fs from 'node:fs';
import path from 'node:path';
import { MIME_BY_EXT, PHOTO_DIR, PHOTO_FILE_RE } from '@/shared/photos';

export async function GET(_req: Request, ctx: RouteContext<'/photos/[taskId]/[file]'>) {
  const { taskId, file } = await ctx.params;
  // 只接受我們自己產生的檔名格式，避免 path traversal
  if (!/^\d+$/.test(taskId) || !PHOTO_FILE_RE.test(file)) return new Response('Not found', { status: 404 });
  const full = path.join(PHOTO_DIR, taskId, file);
  if (!fs.existsSync(full)) return new Response('Not found', { status: 404 });
  const ext = file.split('.').pop()!;
  return new Response(fs.readFileSync(full), {
    headers: { 'Content-Type': MIME_BY_EXT[ext] ?? 'application/octet-stream', 'Cache-Control': 'private, max-age=86400' },
  });
}
