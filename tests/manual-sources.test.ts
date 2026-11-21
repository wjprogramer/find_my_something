// 範例皆為虛構
import { describe, expect, it } from 'vitest';
import { manualSourcesFor } from '@/shared/manual-sources';

const ids = (text: string) =>
  manualSourcesFor({ title: '帆布袋', description: '', places: [{ text }] }).map((x) => [x.source.id, x.links.map((l) => l.label)]);

describe('manualSourcesFor', () => {
  it('提到環狀線 → 新北捷運環狀線連結（帶線別篩選）', () => {
    const r = manualSourcesFor({ title: 'x', places: [{ text: '搭新北捷運環狀線' }] });
    expect(r.map((x) => x.source.id)).toEqual(['ntmetro']);
    expect(r[0].links[0].url).toContain('data_route=3');
  });

  it('提到北捷路線 → 臺北捷運', () => {
    expect(ids('搭板南線到市政府')).toEqual([['trtc', ['依車站查詢']]]);
  });

  it('只寫「捷運」→ 兩家都列', () => {
    expect(ids('捷運上').map(([id]) => id)).toEqual(['ntmetro', 'trtc']);
  });

  it('描述裡提到也算；沒提到捷運就不列', () => {
    expect(manualSourcesFor({ title: 'x', description: '在淡海輕軌上', places: [] })[0].links[0].label).toBe('淡海輕軌拾得物');
    expect(ids('臺鐵樹林站')).toEqual([]);
  });
});
