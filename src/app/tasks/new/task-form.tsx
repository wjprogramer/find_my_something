'use client';

import { useActionState } from 'react';
import { createTaskAction, type CreateTaskState } from '@/app/actions';
import { SOURCE_IDS, SOURCE_INFO } from '@/sources/types';

const CATEGORIES = ['錢包', '手機', '3C', '證件／卡片', '鑰匙', '包包', '雨傘', '衣物配件', '水壺', '其他'];

function Field({ label, error, hint, children }: { label: string; error?: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-sm font-medium">{label}</span>
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-stone-500">{hint}</span>}
      {error && <span className="mt-1 block text-xs text-red-600">{error}</span>}
    </label>
  );
}

export function TaskForm() {
  const [state, action, pending] = useActionState<CreateTaskState, FormData>(createTaskAction, {});
  const v = state.values ?? {};
  const e = state.errors ?? {};
  const str = (k: string) => (typeof v[k] === 'string' ? (v[k] as string) : undefined);
  const checkedSources = Array.isArray(v.sourceIds) ? v.sourceIds : SOURCE_IDS;

  return (
    <form action={action} className="card space-y-5">
      <div className="grid gap-5 sm:grid-cols-[2fr_1fr]">
        <Field label="物品名稱 *" error={e.title}>
          <input name="title" required maxLength={100} defaultValue={str('title')} placeholder="例：黑色長夾" className="field" />
        </Field>
        <Field label="類別" error={e.category}>
          <input name="category" list="categories" defaultValue={str('category')} className="field" />
          <datalist id="categories">
            {CATEGORIES.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
      </div>

      <Field label="描述" error={e.description} hint="顏色、品牌、材質、明顯特徵、裡面有什麼。越具體越好比對。">
        <textarea name="description" rows={4} maxLength={2000} defaultValue={str('description')} className="field" />
      </Field>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="最早可能遺失時間 *" error={e.lostFrom}>
          <input type="datetime-local" name="lostFrom" required defaultValue={str('lostFrom')} className="field" />
        </Field>
        <Field label="最晚可能遺失時間" error={e.lostTo} hint="不確定確切時間就填一個區間">
          <input type="datetime-local" name="lostTo" defaultValue={str('lostTo')} className="field" />
        </Field>
      </div>

      <Field label="可能的遺失地點" error={e.places} hint="一行一個。可以寫縣市區、臺鐵車站、車次、經過的路線，例：中和、搭台鐵 141 車次從板橋到中壢。描述裡寫的路線也會被辨識。">
        <textarea name="places" rows={3} defaultValue={str('places')} className="field" />
      </Field>

      <fieldset>
        <legend className="mb-1 text-sm font-medium">監看來源 *</legend>
        <div className="flex flex-wrap gap-4">
          {SOURCE_IDS.map((id) => (
            <label key={id} className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="sourceIds" value={id} defaultChecked={checkedSources.includes(id)} className="accent-accent" />
              {SOURCE_INFO[id].name}
            </label>
          ))}
        </div>
        {e.sourceIds && <span className="mt-1 block text-xs text-red-600">{e.sourceIds}</span>}
      </fieldset>

      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="照片" error={e.photos} hint="選填，最多 5 張、每張 10MB。只存在本機，不會送出。">
          <input type="file" name="photos" accept="image/jpeg,image/png,image/webp,image/heic" multiple className="text-sm" />
        </Field>
        <Field label="幾天後自動結束" error={e.expiresInDays}>
          <input type="number" name="expiresInDays" min={1} max={180} defaultValue={str('expiresInDays') ?? '30'} className="field" />
        </Field>
      </div>

      <div className="flex justify-end">
        <button type="submit" disabled={pending} className="btn-primary">
          {pending ? '建立中…' : '建立任務'}
        </button>
      </div>
    </form>
  );
}
