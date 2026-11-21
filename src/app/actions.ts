'use server';

import { refresh } from 'next/cache';
import { redirect } from 'next/navigation';
import { z } from 'zod';
import { getDb } from '@/shared/db/singleton';
import { PhotoError, savePhotos, validatePhotos } from '@/shared/photos';
import { addPhotos, clearVerdict, createTask, endTask, extendTask, setVerdict, taskInputSchema } from '@/shared/tasks';
import { kickScheduler } from '@/worker/scheduler';

export interface CreateTaskState {
  errors?: Record<string, string>;
  values?: Record<string, string | string[]>;
}

export async function createTaskAction(_prev: CreateTaskState, form: FormData): Promise<CreateTaskState> {
  const raw = {
    title: String(form.get('title') ?? ''),
    category: String(form.get('category') ?? ''),
    description: String(form.get('description') ?? ''),
    lostFrom: String(form.get('lostFrom') ?? ''),
    lostTo: String(form.get('lostTo') ?? ''),
    places: String(form.get('places') ?? ''),
    sourceIds: form.getAll('sourceIds').map(String),
    expiresInDays: String(form.get('expiresInDays') ?? ''),
  };
  const parsed = taskInputSchema.safeParse(raw);
  if (!parsed.success) {
    const errors: Record<string, string> = {};
    for (const issue of parsed.error.issues) errors[String(issue.path[0] ?? 'form')] ??= issue.message;
    return { errors, values: raw };
  }

  let photos: File[];
  try {
    photos = validatePhotos(form.getAll('photos').filter((f): f is File => f instanceof File));
  } catch (e) {
    if (e instanceof PhotoError) return { errors: { photos: e.message }, values: raw };
    throw e;
  }

  const db = getDb();
  const task = createTask(db, raw);
  addPhotos(db, task.id, await savePhotos(task.id, photos));
  kickScheduler(); // 新任務馬上在背景爬取與判斷，不等下一次排程
  redirect(`/tasks/${task.id}`);
}

const id = z.coerce.number().int().positive();

export async function endTaskAction(form: FormData) {
  const status = z.enum(['found', 'abandoned']).parse(form.get('status'));
  endTask(getDb(), id.parse(form.get('taskId')), status);
  refresh();
}

export async function extendTaskAction(form: FormData) {
  extendTask(getDb(), id.parse(form.get('taskId')), 30);
  refresh();
}

export async function verdictAction(form: FormData) {
  const verdict = z.enum(['yes', 'no', 'unsure']).parse(form.get('verdict'));
  const itemId = z.string().min(1).max(200).parse(form.get('itemId'));
  setVerdict(getDb(), id.parse(form.get('taskId')), itemId, verdict);
  refresh();
}

/** 把「不是」改回未判斷 */
export async function undoVerdictAction(form: FormData) {
  const itemId = z.string().min(1).max(200).parse(form.get('itemId'));
  clearVerdict(getDb(), id.parse(form.get('taskId')), itemId);
  refresh();
}
