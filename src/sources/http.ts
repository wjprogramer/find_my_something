import { BlockedError } from './types';

export const USER_AGENT = 'find-my-something/0.1 (+self-hosted lost item tracker)';

/** 同一來源連續請求的最短間隔（YouBike robots.txt 要求 Crawl-delay: 5） */
export const POLITE_DELAY_MS = 5_000;

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

export async function politeFetchText(url: string, timeoutMs = 60_000): Promise<string> {
  const res = await fetch(url, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'text/html,text/csv,application/json;q=0.9,*/*;q=0.8' },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 403 || res.status === 429) {
    throw new BlockedError(`${url} 回應 ${res.status}`);
  }
  if (!res.ok) throw new Error(`${url} 回應 ${res.status}`);
  return res.text();
}
