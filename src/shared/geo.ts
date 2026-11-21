// 從使用者輸入的地點／描述（自由文字）辨識行政區、臺鐵車站、車次，並計算距離。
// 對照表由 scripts/update-geo.ts 從政府開放資料產生。
import districtsData from './data/districts.json';
import stationsData from './data/tra-stations.json';
import { COUNTIES, normalizeTw, parseAdminArea, type County } from './taiwan';

export interface Station {
  code: string;
  name: string;
  city?: string;
  district?: string;
  lat: number;
  lng: number;
}

export interface Area {
  city: County;
  district?: string;
}

export interface TaskGeo {
  areas: Area[];
  /** 依出現順序（視為路線順序） */
  stations: Station[];
  trainNos: string[];
}

export const STATIONS = stationsData as Station[];
const STATION_BY_CODE = new Map(STATIONS.map((s) => [s.code, s]));
const DISTRICTS = districtsData as Record<string, string[]>;

export const stationByCode = (code: string) => STATION_BY_CODE.get(code);

// 「中和區」或不帶尾字的「中和」都可辨識；不帶尾字時只收全台唯一、2 字以上、且後面不是路名的
const DISTRICT_FULL = new Map<string, Area[]>();
const DISTRICT_BARE = new Map<string, Area[]>();
for (const [city, list] of Object.entries(DISTRICTS)) {
  for (const d of list) {
    const area = { city: city as County, district: d };
    DISTRICT_FULL.set(d, [...(DISTRICT_FULL.get(d) ?? []), area]);
    const bare = d.slice(0, -1);
    if (bare.length >= 2) DISTRICT_BARE.set(bare, [...(DISTRICT_BARE.get(bare) ?? []), area]);
  }
}
/** 縣市簡稱（新竹、嘉義有縣也有市，不收） */
const CITY_BARE = new Map<string, County>(
  COUNTIES.map((c) => [c.slice(0, -1), c] as const).filter(([b]) => b !== '新竹' && b !== '嘉義'),
);
const NOT_AFTER = /^[東西南北中]?[路街道巷弄里村段]/;

const RAIL_CONTEXT = /臺鐵|火車|車次|自強|莒光|區間|普悠瑪|太魯閣|車站/;
const TRAIN_NO_RE = /車次\s*[:：]?\s*(\d{1,4})|(\d{1,4})\s*(?:車次|次車|次)(?!數)/g;
// 長的站名先比對（例如「新左營」優先於「左營」）
const STATIONS_BY_LEN = [...STATIONS].filter((s) => s.name.length >= 2).sort((a, b) => b.name.length - a.name.length);

function findAll(text: string, word: string): number[] {
  const out: number[] = [];
  for (let i = text.indexOf(word); i >= 0; i = text.indexOf(word, i + word.length)) out.push(i);
  return out;
}

function findStations(text: string): { station: Station; at: number }[] {
  const railText = RAIL_CONTEXT.test(text);
  const found: { station: Station; at: number }[] = [];
  const taken: [number, number][] = [];
  for (const s of STATIONS_BY_LEN) {
    for (const at of findAll(text, s.name)) {
      const end = at + s.name.length;
      if (taken.some(([a, b]) => at < b && end > a)) continue;
      // 有鐵路語境，或明確寫「X站／X車站／X火車站」才算車站
      if (!railText && !/^(火車站|車站|站)/.test(text.slice(end))) continue;
      taken.push([at, end]);
      found.push({ station: s, at });
    }
  }
  return found;
}

function findAreas(text: string): Area[] {
  const out: Area[] = [];
  const head = parseAdminArea(text);
  if (head.city) out.push({ city: head.city, district: head.district });
  for (const [name, areas] of DISTRICT_FULL) {
    if (areas.length === 1 && text.includes(name)) out.push(areas[0]);
  }
  for (const [bare, areas] of DISTRICT_BARE) {
    if (areas.length !== 1) continue;
    if (findAll(text, bare).some((at) => !NOT_AFTER.test(text.slice(at + bare.length)))) out.push(areas[0]);
  }
  for (const [bare, city] of CITY_BARE) {
    if (findAll(text, bare).some((at) => !NOT_AFTER.test(text.slice(at + bare.length)))) out.push({ city });
  }
  return out;
}

/** 辨識任務的地點資訊。places 每行一個；description 也會掃描（路線常寫在描述裡）。 */
export function parseTaskGeo(input: { places: { text: string }[]; description?: string | null }): TaskGeo {
  const texts = [...input.places.map((p) => p.text), input.description ?? ''].map(normalizeTw).filter(Boolean);
  const areas: Area[] = [];
  const stations: { station: Station; order: number }[] = [];
  const trainNos = new Set<string>();

  texts.forEach((text, i) => {
    areas.push(...findAreas(text));
    for (const { station, at } of findStations(text)) stations.push({ station, order: i * 10_000 + at });
    if (RAIL_CONTEXT.test(text)) {
      for (const m of text.matchAll(TRAIN_NO_RE)) trainNos.add(String(Number(m[1] ?? m[2])));
    }
  });

  const orderedStations: Station[] = [];
  for (const { station } of stations.sort((a, b) => a.order - b.order)) {
    if (!orderedStations.some((s) => s.code === station.code)) orderedStations.push(station);
  }
  for (const s of orderedStations) if (s.city) areas.push({ city: s.city as County, district: s.district });

  const seen = new Set<string>();
  const uniqAreas = areas.filter((a) => {
    const k = `${a.city}|${a.district ?? ''}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { areas: uniqAreas, stations: orderedStations, trainNos: [...trainNos] };
}

export const isEmptyGeo = (g: TaskGeo) => !g.areas.length && !g.stations.length && !g.trainNos.length;

/** 臺鐵拾得物地點：「車站 : 1100 - 中壢」或「車上 車次 : 141」 */
export function parseTraPlace(text: string | null | undefined): { station?: Station; trainNo?: string } {
  if (!text) return {};
  const st = /車站\s*:\s*(\d{4})/.exec(text);
  const tr = /車次\s*:\s*(\d{1,4})/.exec(text);
  return { station: st ? stationByCode(st[1]) : undefined, trainNo: tr ? String(Number(tr[1])) : undefined };
}

const R = 6371;
const rad = (d: number) => (d * Math.PI) / 180;

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** 點到路線（依序連接各站的折線）的最短距離；只有一站時就是到該站的距離 */
export function distanceToRouteKm(p: { lat: number; lng: number }, route: { lat: number; lng: number }[]): number {
  if (route.length === 0) return Infinity;
  if (route.length === 1) return distanceKm(p, route[0]);
  // 台灣範圍小，用等距投影近似
  const kx = 111.32 * Math.cos(rad(p.lat));
  const ky = 110.57;
  const xy = (q: { lat: number; lng: number }) => [(q.lng - p.lng) * kx, (q.lat - p.lat) * ky];
  let best = Infinity;
  for (let i = 0; i < route.length - 1; i++) {
    const [ax, ay] = xy(route[i]);
    const [bx, by] = xy(route[i + 1]);
    const dx = bx - ax;
    const dy = by - ay;
    const len2 = dx * dx + dy * dy;
    const t = len2 ? Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2)) : 0;
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}
