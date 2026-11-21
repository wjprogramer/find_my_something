// 所有 fixture 都是依真實格式手寫的虛構資料，不含任何真實拾得物或個人資料。
import { describe, expect, it } from 'vitest';
import { extractPoliceTitle, parsePoliceCsv, parsePoliceDate } from '@/sources/police';
import { createTraAdapter, parseTraPage, traCutoff, traPageUrl } from '@/sources/tra';
import { BlockedError, ParseError } from '@/sources/types';
import { parseYoubikeHtml } from '@/sources/youbike';

const NOW = new Date('2026-11-21T12:00:00+08:00');

describe('police', () => {
  const csv = [
    '\uFEFFOP_AC_RCNO,OP_AC_UNIT_NM1,OP_AC_UNIT_NM2,OP_AC_UNIT_NM3,OP_PU_DATE,OP_PU_PLACE,OP_AN_CONTENT',
    '收據編號,受理單位警局,受理單位分局,受理單位派出所,拾得日期時間,拾得地點,公告內容',
    "\uFEFFTEST0001,範例市政府警察局,範例分局,範例派出所,'202611201530',臺北市大安區範例路1號,拾得人拾獲：黑色皮夾1個，請失主於公告期間六個月內攜帶本人印章及身分證件前來認領。",
    "TEST0002,範例市政府警察局,範例分局,範例派出所,'202611190900',台中市西屯區範例路2號,範例飯店115年10月旅客遺留物，請失主於公告期間六個月內攜帶本人印章及身分證件前往認領。",
    "TEST0003,範例市政府警察局,範例分局,範例派出所,'211306211530',高雄市前鎮區範例路3號,拾得人拾獲：雨傘1支，請失主於公告期間六個月內攜帶本人印章及身分證件前來認領。",
  ].join('\n');

  it('解析欄位、跳過中文欄位列、清掉 BOM、過濾未來日期', () => {
    const items = parsePoliceCsv(csv, NOW);
    expect(items.map((i) => i.externalId)).toEqual(['TEST0001', 'TEST0002']);
    expect(items[0]).toMatchObject({
      sourceId: 'police',
      title: '黑色皮夾1個',
      city: '臺北市',
      district: '大安區',
      custodian: '範例派出所',
    });
    expect(items[0].foundAt?.toISOString()).toBe('2026-11-20T07:30:00.000Z');
    expect(items[1]).toMatchObject({ city: '臺中市', district: '西屯區' });
  });

  it('不符合「拾獲：…，請失主」格式時用全文當標題', () => {
    expect(extractPoliceTitle('範例飯店旅客遺留物，請失主…')).toBe('範例飯店旅客遺留物，請失主…');
    expect(extractPoliceTitle('拾得人在計程車上拾獲：耳機1副，請失主…')).toBe('耳機1副');
  });

  it('日期格式', () => {
    expect(parsePoliceDate("'202611201530'")?.toISOString()).toBe('2026-11-20T07:30:00.000Z');
    expect(parsePoliceDate('bad')).toBeUndefined();
  });

  it('缺欄位時丟 ParseError', () => {
    expect(() => parsePoliceCsv('A,B\n1,2', NOW)).toThrow(ParseError);
  });
});

const traRow = (date: string, place: string, name: string, code: string) => `
    <tr>
      <td>${date}</td><td>${place}</td><td>一般物品</td><td>${name}</td>
      <td>未領取</td><td>範例</td><td>02-0000000</td><td>${code}</td>
    </tr>`;

const traHtml = (rows: string[], lastPage = 3) => `
<html><body>
  <table class="itinerary-controls">
    <CAPTION class="sr-only">建議搭乘車次</CAPTION>
    <tr>
      <th>拾獲日期</th><th>拾獲地點</th><th>物品分類</th><th>物品名稱</th>
      <th>狀態</th><th>保管單位</th><th>服務電話</th><th>物品代號</th>
    </tr>
    ${rows.join('')}
  </table>
  <ul class="pagination">
    <li><a href="/tra-tip-web/tip/tip00E/tipE11/goTE11?page=1" aria-label="Next">›</a></li>
    <li><a href="/tra-tip-web/tip/tip00E/tipE11/goTE11?page=${lastPage}" aria-label="Latest">»</a></li>
  </ul>
</body></html>`;

describe('tra', () => {
  it('解析表格與最後一頁', () => {
    const page = parseTraPage(
      traHtml([
        traRow('2026-11-21', '車站 : 9999 - 範例', '藍色雨傘', '9999-026-00001'),
        traRow('2026-11-20', '車上 車次 : 123', '黑色背包', '9999-026-00002'),
      ], 841),
    );
    expect(page.lastPage).toBe(841);
    expect(page.items).toHaveLength(2);
    expect(page.items[0]).toMatchObject({
      sourceId: 'tra',
      externalId: '9999-026-00001',
      title: '藍色雨傘',
      category: '一般物品',
      custodian: '臺鐵範例站',
      custodianPhone: '02-0000000',
    });
    expect((page.items[0].raw as { station?: string }).station).toBe('範例');
    expect((page.items[1].raw as { station?: string }).station).toBeUndefined();
    // 真實站碼可對照出縣市
    const real = parseTraPage(traHtml([traRow('2026-11-21', '車站 : 1070 - 鶯歌', '袋子', '1070-026-00001')]));
    expect(real.items[0]).toMatchObject({ city: '新北市', district: '鶯歌區' });
  });

  it('欄位改變時丟 ParseError', () => {
    expect(() => parseTraPage('<table><tr><th>拾獲日期</th><th>別的</th></tr></table>')).toThrow(ParseError);
    expect(() => parseTraPage('<html></html>')).toThrow(ParseError);
  });

  it('page 參數從 0 開始', () => {
    expect(traPageUrl(0)).not.toContain('page=');
    expect(traPageUrl(2)).toContain('page=2');
  });

  it('cutoff：已涵蓋 since 時只往回補 1 天', () => {
    const since = new Date('2026-11-01T00:00:00+08:00');
    const lastSeen = new Date('2026-11-20T00:00:00+08:00');
    expect(traCutoff({ now: NOW, since })).toEqual(since);
    expect(traCutoff({ now: NOW, since, lastSeenFoundAt: lastSeen, coveredFrom: since }).toISOString()).toBe(
      '2026-11-18T16:00:00.000Z',
    );
    // 新任務的 since 比已涵蓋範圍更早 → 要翻回 since
    const earlier = new Date('2026-10-01T00:00:00+08:00');
    expect(traCutoff({ now: NOW, since: earlier, lastSeenFoundAt: lastSeen, coveredFrom: since })).toEqual(earlier);
  });

  it('翻頁直到早於 cutoff', async () => {
    const pages = [
      traHtml([traRow('2026-11-21', '車上 車次 : 1', 'A', 'X-1'), traRow('2026-11-20', '車上 車次 : 1', 'B', 'X-2')]),
      traHtml([traRow('2026-11-19', '車上 車次 : 1', 'C', 'X-3'), traRow('2026-11-18', '車上 車次 : 1', 'D', 'X-4')]),
      traHtml([traRow('2026-11-10', '車上 車次 : 1', 'E', 'X-5')]),
    ];
    const requested: string[] = [];
    const adapter = createTraAdapter({
      delayMs: 0,
      fetchText: async (url) => {
        requested.push(url);
        const page = Number(/page=(\d+)/.exec(url)?.[1] ?? 0);
        return pages[page];
      },
    });
    const items = await adapter.fetchItems({ now: NOW, since: new Date('2026-11-19T00:00:00+08:00') });
    expect(requested).toHaveLength(2);
    expect(items.map((i) => i.externalId)).toEqual(['X-1', 'X-2', 'X-3', 'X-4']);
  });
});

describe('youbike', () => {
  const nextData = {
    props: {
      pageProps: {
        lostClassResponse: { retCode: 1, retVal: [] },
        lostThingsResponse: {
          retCode: 1,
          retVal: [
            {
              lost_id: 'YBTEST0001',
              name: '黑色雨傘',
              lost_place: '範例公園',
              lost_date: '2026-11-20 00:00:00',
              lost_class_name: '雨具',
              area_code: '07',
              service_center_name: '*範例服務中心',
              status: 0,
            },
            {
              lost_id: 'YBTEST0002',
              name: '水壺',
              lost_place: '新北市板橋區範例路1號',
              lost_date: '2026-11-19 00:00:00',
              area_code: '00',
              service_center_name: '範例服務中心',
            },
          ],
        },
      },
    },
  };
  const html = `<html><body><script id="__NEXT_DATA__" type="application/json">${JSON.stringify(nextData)}</script></body></html>`;

  it('從 __NEXT_DATA__ 解析，地址優先、否則用 area_code 對照縣市', () => {
    const items = parseYoubikeHtml(html);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      sourceId: 'youbike',
      externalId: 'YBTEST0001',
      title: '黑色雨傘',
      category: '雨具',
      city: '桃園市',
      custodian: 'YouBike 範例服務中心',
    });
    expect(items[0].foundAt?.toISOString()).toBe('2026-11-19T16:00:00.000Z');
    expect(items[1]).toMatchObject({ city: '新北市', district: '板橋區' });
  });

  it('被 Imperva 擋下時丟 BlockedError，結構改變丟 ParseError', () => {
    expect(() => parseYoubikeHtml('<html>Request unsuccessful. Incapsula incident ID: 0</html>')).toThrow(BlockedError);
    expect(() => parseYoubikeHtml('<html></html>')).toThrow(ParseError);
    expect(() =>
      parseYoubikeHtml('<script id="__NEXT_DATA__">{"props":{"pageProps":{}}}</script>'),
    ).toThrow(ParseError);
  });
});
