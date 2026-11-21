// 範例皆為虛構路線
import { describe, expect, it } from 'vitest';
import { placeScore } from '@/judge/prefilter';
import type { foundItems, tasks } from '@/shared/db/schema';
import { distanceKm, distanceToRouteKm, parseTaskGeo, parseTraPlace, stationByCode } from '@/shared/geo';

type Task = typeof tasks.$inferSelect;
type Item = typeof foundItems.$inferSelect;

const geoOf = (...lines: string[]) => parseTaskGeo({ places: lines.map((text) => ({ text })) });

describe('parseTaskGeo', () => {
  it('不帶縣市的區名、臺鐵站名與車次', () => {
    const g = geoOf('永和', '搭臺鐵 123 次從樹林到桃園');
    expect(g.areas).toEqual(
      expect.arrayContaining([
        { city: '新北市', district: '永和區' },
        { city: '新北市', district: '樹林區' },
        { city: '桃園市', district: '桃園區' },
      ]),
    );
    expect(g.stations.map((s) => s.name)).toEqual(['樹林', '桃園']);
    expect(g.trainNos).toEqual(['123']);
  });

  it('描述裡的路線也會辨識；「X火車站」不需要其他鐵路語境', () => {
    const g = parseTaskGeo({ places: [], description: '從新竹火車站出發，坐到竹南火車站' });
    expect(g.stations.map((s) => s.name)).toEqual(['新竹', '竹南']);
  });

  it('沒有鐵路語境時，站名不算車站', () => {
    expect(geoOf('在鶯歌老街附近').stations).toEqual([]);
  });

  it('路名不當成行政區', () => {
    expect(geoOf('和平東路').areas).toEqual([]);
    expect(geoOf('中和路').areas).toEqual([]);
    expect(geoOf('復興路上').areas).toEqual([]);
  });

  it('全台重複的區名不帶縣市時不辨識；帶縣市就可以', () => {
    expect(geoOf('東區').areas).toEqual([]);
    expect(geoOf('臺南市東區').areas).toContainEqual({ city: '臺南市', district: '東區' });
  });

  it('時間不會被當成車次', () => {
    expect(geoOf('臺鐵 17:38 那班').trainNos).toEqual([]);
  });

  it('台／臺 都可以', () => {
    expect(geoOf('台北車站').stations.map((s) => s.name)).toEqual(['臺北']);
  });
});

describe('距離', () => {
  it('站到路線的距離', () => {
    const shulin = stationByCode('1040')!; // 樹林
    const taoyuan = stationByCode('1080')!; // 桃園
    const yingge = stationByCode('1070')!; // 鶯歌（樹林與桃園之間）
    const hsinchu = stationByCode('1210')!; // 新竹
    expect(distanceToRouteKm(yingge, [shulin, taoyuan])).toBeLessThan(5);
    expect(distanceToRouteKm(hsinchu, [shulin, taoyuan])).toBeGreaterThan(30);
    expect(distanceKm(shulin, shulin)).toBe(0);
  });

  it('臺鐵地點格式', () => {
    expect(parseTraPlace('車站 : 1070 - 鶯歌').station?.name).toBe('鶯歌');
    expect(parseTraPlace('車上 車次 : 0123').trainNo).toBe('123');
    expect(parseTraPlace(null)).toEqual({});
  });
});

describe('placeScore（路線）', () => {
  const task: Task = {
    id: 1,
    title: '帆布袋',
    description: '',
    category: null,
    lostFrom: new Date('2026-11-18T17:00:00+08:00'),
    lostTo: new Date('2026-11-18T20:00:00+08:00'),
    places: [{ text: '永和' }, { text: '搭臺鐵 123 次從樹林到桃園' }],
    sourceIds: ['tra'],
    status: 'active',
    expiresAt: new Date('2026-12-31T00:00:00+08:00'),
    lastJudgedAt: null,
    endedAt: null,
    createdAt: new Date(),
    updatedAt: new Date(),
  };
  const tra = (placeText: string, date = '2026-11-18', over: Partial<Item> = {}): Item => {
    const st = parseTraPlace(placeText).station;
    return {
      id: `tra:${placeText}`,
      sourceId: 'tra',
      externalId: placeText,
      title: '袋子',
      description: null,
      category: null,
      foundAt: new Date(`${date}T00:00:00+08:00`),
      placeText,
      city: st?.city ?? null,
      district: st?.district ?? null,
      custodian: null,
      custodianPhone: null,
      url: null,
      raw: {},
      firstSeenAt: new Date(),
      lastSeenAt: new Date(),
      ...over,
    };
  };

  it('同一班車且日期相符 1；日期差太多 0.6', () => {
    expect(placeScore(task, tra('車上 車次 : 123', '2026-11-18'))).toBe(1);
    expect(placeScore(task, tra('車上 車次 : 123', '2026-11-25'))).toBe(0.6);
  });

  it('路線上的站高、路線外的站低', () => {
    expect(placeScore(task, tra('車站 : 1040 - 樹林'))).toBe(1);
    expect(placeScore(task, tra('車站 : 1070 - 鶯歌'))).toBe(0.9); // 在樹林與桃園之間
    expect(placeScore(task, tra('車站 : 1210 - 新竹'))).toBe(0.2);
  });

  it('車上拾獲但車次不同：地點未知 0.5', () => {
    expect(placeScore(task, tra('車上 車次 : 999'))).toBe(0.5);
  });
});
