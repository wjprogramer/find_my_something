// 不能自動爬取的來源（robots.txt 不允許或沒有公開介面）：
// 任務內容提到相關關鍵字時，在任務頁提供手動查詢連結。
import { normalizeTw } from './taiwan';

export interface ManualLink {
  label: string;
  url: string;
}

export interface ManualSource {
  id: string;
  name: string;
  /** 為什麼不能自動爬 */
  reason: string;
  phone?: string;
  /** 依任務文字決定要給哪些連結（回傳空陣列 = 不相關） */
  links(text: string): ManualLink[];
}

const NTMETRO_BASE = 'https://www.ntmetro.com.tw/missing/?mode=search&parent_id=10075&type_id=10117';
const NTMETRO_LINES: { route: string; name: string; re: RegExp }[] = [
  { route: '3', name: '環狀線', re: /環狀線/ },
  { route: '1', name: '淡海輕軌', re: /淡海/ },
  { route: '2', name: '安坑輕軌', re: /安坑/ },
  { route: '104', name: '三鶯線', re: /三鶯/ },
];

const TRTC_RE = /臺北捷運|(?<!新)北捷|板南線|淡水信義線|信義線|淡水線|松山新店線|新店線|中和新蘆線|新蘆線|文湖線|紅線|藍線|綠線|橘線|棕線/;

export const MANUAL_SOURCES: ManualSource[] = [
  {
    id: 'ntmetro',
    name: '新北捷運遺失物查詢',
    reason: '網站的 robots.txt 不允許自動爬取',
    phone: '02-2805-9877',
    links(text) {
      const lines = NTMETRO_LINES.filter((l) => l.re.test(text));
      if (lines.length) return lines.map((l) => ({ label: `${l.name}拾得物`, url: `${NTMETRO_BASE}&data_route=${l.route}` }));
      return /新北捷運|輕軌|捷運/.test(text) ? [{ label: '全部線別', url: NTMETRO_BASE }] : [];
    },
  },
  {
    id: 'trtc',
    name: '臺北捷運遺失物查詢',
    reason: '查詢系統沒有公開的 API',
    links(text) {
      return TRTC_RE.test(text) || (/捷運/.test(text) && !/新北捷運|環狀線|輕軌|三鶯/.test(text))
        ? [{ label: '依車站查詢', url: 'https://web.metro.taipei/losequery2019/metrostation' }]
        : [];
    },
  },
];

/** 回傳與任務相關的手動查詢來源 */
export function manualSourcesFor(task: { title: string; description?: string | null; places: { text: string }[] }) {
  const text = normalizeTw([task.title, task.description ?? '', ...task.places.map((p) => p.text)].join('\n'));
  return MANUAL_SOURCES.map((s) => ({ source: s, links: s.links(text) })).filter((x) => x.links.length > 0);
}
