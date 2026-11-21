// 台灣行政區解析：從地址或地點文字抓出縣市與鄉鎮市區（第一版只做行政區層級）。

export const COUNTIES = [
  '臺北市', '新北市', '桃園市', '臺中市', '臺南市', '高雄市',
  '基隆市', '新竹市', '嘉義市',
  '新竹縣', '苗栗縣', '彰化縣', '南投縣', '雲林縣', '嘉義縣', '屏東縣',
  '宜蘭縣', '花蓮縣', '臺東縣', '澎湖縣', '金門縣', '連江縣',
] as const;

export type County = (typeof COUNTIES)[number];

/** 「台」統一成「臺」，去掉空白。 */
export function normalizeTw(text: string): string {
  return text.replace(/台/g, '臺').replace(/\s+/g, '');
}

export interface AdminArea {
  city?: County;
  district?: string;
}

const COUNTY_RE = new RegExp(`^(${COUNTIES.join('|')})`);
// 鄉鎮市區：1～3 個字 + 區／鄉／鎮／市（例：士林區、埔里鎮、三地門鄉、東區）
const DISTRICT_RE = /^([一-鿿]{1,3}?[區鄉鎮市])/;

/** 從開頭是縣市的地址解析縣市與鄉鎮市區。開頭不是縣市就回傳空物件。 */
export function parseAdminArea(text: string | undefined | null): AdminArea {
  if (!text) return {};
  const s = normalizeTw(text);
  const m = COUNTY_RE.exec(s);
  if (!m) return {};
  const city = m[1] as County;
  const rest = s.slice(city.length);
  const d = DISTRICT_RE.exec(rest);
  return d ? { city, district: d[1] } : { city };
}

/** 'YYYY-MM-DD' 或 'YYYY-MM-DD HH:mm:ss' 視為台灣時間（+08:00）。 */
export function parseTaipeiDateTime(s: string | undefined | null): Date | undefined {
  if (!s) return undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?$/.exec(s.trim());
  if (!m) return undefined;
  const [, y, mo, d, hh = '00', mi = '00', ss = '00'] = m;
  const date = new Date(`${y}-${mo}-${d}T${hh}:${mi}:${ss}+08:00`);
  return Number.isNaN(date.getTime()) ? undefined : date;
}
