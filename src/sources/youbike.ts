import * as cheerio from 'cheerio';
import { parseAdminArea, parseTaipeiDateTime, type County } from '@/shared/taiwan';
import { politeFetchText } from './http';
import { BlockedError, ParseError, type FoundItem, type SourceAdapter } from './types';

// YouBike 官網失物招領。頁面的 __NEXT_DATA__ 內含所有縣市的資料，一次 GET 即可。
export const YOUBIKE_URL = 'https://www.youbike.com.tw/region/main/lostnfound/';

/** YouBike area_code → 縣市（由服務中心名稱對照得出） */
export const YOUBIKE_AREAS: Record<string, County> = {
  '00': '臺北市',
  '01': '臺中市',
  '05': '新北市',
  '07': '桃園市',
  '08': '嘉義市',
  '09': '新竹市',
  '0A': '苗栗縣',
  '0B': '新竹縣',
  '10': '新竹市', // 新竹科學園區（橫跨新竹市、新竹縣）
  '11': '嘉義縣',
  '12': '高雄市',
  '13': '臺南市',
  '14': '屏東縣',
  '15': '臺東縣',
};

interface YoubikeLost {
  lost_id: string;
  name: string;
  lost_place?: string;
  lost_date?: string;
  lost_class_name?: string;
  area_code?: string;
  service_center_name?: string;
  status?: number;
}

export function parseYoubikeHtml(html: string): FoundItem[] {
  const $ = cheerio.load(html);
  const json = $('script#__NEXT_DATA__').text();
  if (!json) {
    if (/Incapsula incident|Request unsuccessful/i.test(html)) {
      throw new BlockedError('YouBike 頁面被 Imperva 防護擋下');
    }
    throw new ParseError('YouBike 頁面找不到 __NEXT_DATA__');
  }
  const data = JSON.parse(json);
  const res = data?.props?.pageProps?.lostThingsResponse;
  if (!res || !Array.isArray(res.retVal)) throw new ParseError('YouBike __NEXT_DATA__ 結構改變');

  return (res.retVal as YoubikeLost[])
    .filter((x) => x.lost_id && x.name)
    .map((x) => {
      const fromPlace = parseAdminArea(x.lost_place);
      const city = fromPlace.city ?? (x.area_code ? YOUBIKE_AREAS[x.area_code] : undefined);
      return {
        sourceId: 'youbike' as const,
        externalId: x.lost_id,
        title: x.name,
        category: x.lost_class_name,
        foundAt: parseTaipeiDateTime(x.lost_date),
        placeText: x.lost_place,
        city,
        district: fromPlace.district,
        custodian: x.service_center_name ? `YouBike ${x.service_center_name.replace(/^\*/, '')}` : undefined,
        url: YOUBIKE_URL,
        raw: x,
      };
    });
}

export const youbikeAdapter: SourceAdapter = {
  id: 'youbike',
  name: 'YouBike 失物招領',
  minIntervalMinutes: 6 * 60,
  manualUrl: YOUBIKE_URL,
  async fetchItems() {
    return parseYoubikeHtml(await politeFetchText(YOUBIKE_URL));
  },
};
