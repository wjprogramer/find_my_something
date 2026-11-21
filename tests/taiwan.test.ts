import { describe, expect, it } from 'vitest';
import { parseAdminArea, parseTaipeiDateTime } from '@/shared/taiwan';

describe('parseAdminArea', () => {
  it.each([
    ['臺北市士林區中正路1號', '臺北市', '士林區'],
    ['台北市大安區', '臺北市', '大安區'],
    ['南投縣埔里鎮某某街1號', '南投縣', '埔里鎮'],
    ['新竹市東區某某路100號', '新竹市', '東區'],
    ['屏東縣三地門鄉某村', '屏東縣', '三地門鄉'],
    ['苗栗縣苗栗市某某路', '苗栗縣', '苗栗市'],
    ['桃園市大園區桃園國際機場第二航廈', '桃園市', '大園區'],
  ])('%s → %s %s', (text, city, district) => {
    expect(parseAdminArea(text)).toEqual({ city, district });
  });

  it('開頭不是縣市就不解析', () => {
    expect(parseAdminArea('捷運某某站出口')).toEqual({});
    expect(parseAdminArea(undefined)).toEqual({});
  });
});

describe('parseTaipeiDateTime', () => {
  it('日期視為台灣時間', () => {
    expect(parseTaipeiDateTime('2026-11-20')?.toISOString()).toBe('2026-11-19T16:00:00.000Z');
    expect(parseTaipeiDateTime('2026-11-20 10:30:00')?.toISOString()).toBe('2026-11-20T02:30:00.000Z');
  });
  it('格式錯誤回傳 undefined', () => {
    expect(parseTaipeiDateTime('20261120')).toBeUndefined();
    expect(parseTaipeiDateTime('')).toBeUndefined();
  });
});
