import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './db/client';

export const PHOTO_DIR = path.join(DATA_DIR, 'photos');
export const MAX_PHOTOS = 5;
export const MAX_PHOTO_BYTES = 10 * 1024 * 1024;

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};
export const MIME_BY_EXT = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));

/** 檔名只允許我們自己產生的格式，避免 path traversal */
export const PHOTO_FILE_RE = /^[a-f0-9]{32}\.(jpg|png|webp|heic|heif)$/;

export class PhotoError extends Error {}

/** 驗證照片，回傳非空的檔案。任何一張不合格就丟 PhotoError（整批拒絕）。 */
export function validatePhotos(files: File[]): File[] {
  const real = files.filter((f) => f.size > 0);
  if (real.length > MAX_PHOTOS) throw new PhotoError(`照片最多 ${MAX_PHOTOS} 張`);
  for (const f of real) {
    if (!EXT[f.type]) throw new PhotoError(`不支援的檔案格式：${f.name}`);
    if (f.size > MAX_PHOTO_BYTES) throw new PhotoError(`照片太大（上限 10MB）：${f.name}`);
  }
  return real;
}

/** 驗證並存檔，回傳存好的檔名。 */
export async function savePhotos(taskId: number, files: File[], dir = PHOTO_DIR) {
  const real = validatePhotos(files);
  if (real.length === 0) return [];
  const target = path.join(dir, String(taskId));
  fs.mkdirSync(target, { recursive: true });
  const saved: { file: string; mime: string }[] = [];
  for (const f of real) {
    const file = `${crypto.randomBytes(16).toString('hex')}.${EXT[f.type]}`;
    fs.writeFileSync(path.join(/* turbopackIgnore: true */ target, file), Buffer.from(await f.arrayBuffer()));
    saved.push({ file, mime: f.type });
  }
  return saved;
}
