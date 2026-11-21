// 產生地理對照表（皆來自政府開放資料，政府資料開放授權條款第 1 版）：
// - src/shared/data/tra-stations.json：臺鐵車站基本資料集 https://data.gov.tw/dataset/33425
// - src/shared/data/districts.json：從警政拾得物資料的地址統計出的「縣市 → 鄉鎮市區」
//   https://data.gov.tw/dataset/7317
//   npm run update-geo
import fs from 'node:fs';
import path from 'node:path';
import { parse } from 'csv-parse/sync';
import { USER_AGENT } from '../src/sources/http';
import { POLICE_CSV_URL } from '../src/sources/police';
import { parseAdminArea } from '../src/shared/taiwan';

const STATIONS_URL = 'https://ods.railway.gov.tw/tra-ods-web/ods/download/dataResource/0518b833e8964d53bfea3f7691aea0ee';
const OUT = path.resolve(import.meta.dirname, '../src/shared/data');

async function get(url: string) {
  const res = await fetch(url, { headers: { 'User-Agent': USER_AGENT }, signal: AbortSignal.timeout(180_000) });
  if (!res.ok) throw new Error(`${url} ${res.status}`);
  return (await res.text()).replace(/^﻿/, '');
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true });

  const raw = JSON.parse(await get(STATIONS_URL)) as {
    stationCode: string;
    stationName: string;
    stationAddrTw: string;
    gps: string;
  }[];
  const stations = raw
    .map((s) => {
      const [lat, lng] = s.gps.trim().split(/\s+/).map(Number);
      const { city, district } = parseAdminArea(s.stationAddrTw);
      return { code: s.stationCode, name: s.stationName.replace(/^台/, '臺'), city, district, lat, lng };
    })
    .filter((s) => s.code && s.name && Number.isFinite(s.lat) && Number.isFinite(s.lng))
    .sort((a, b) => a.code.localeCompare(b.code));
  fs.writeFileSync(path.join(OUT, 'tra-stations.json'), JSON.stringify(stations, null, 1) + '\n');
  console.log(`tra-stations.json：${stations.length} 站`);

  const rows = parse(await get(POLICE_CSV_URL), { columns: true, relax_column_count: true }) as Record<string, string>[];
  const counts = new Map<string, number>();
  const add = (addr?: string) => {
    const { city, district } = parseAdminArea(addr);
    if (city && district) counts.set(`${city}|${district}`, (counts.get(`${city}|${district}`) ?? 0) + 1);
  };
  for (const r of rows) add(r.OP_PU_PLACE);
  for (const s of raw) add(s.stationAddrTw);
  // 出現 3 次以上才收，避免地址打錯造成的雜訊
  const byCity: Record<string, string[]> = {};
  for (const [key, n] of [...counts].sort()) {
    if (n < 3) continue;
    const [city, district] = key.split('|');
    (byCity[city] ??= []).push(district);
  }
  fs.writeFileSync(path.join(OUT, 'districts.json'), JSON.stringify(byCity, null, 1) + '\n');
  console.log(`districts.json：${Object.values(byCity).flat().length} 個鄉鎮市區`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
