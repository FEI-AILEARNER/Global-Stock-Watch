import { readFileSync } from 'node:fs';

import { HISTORY_CACHE_MS, fetchYahooHistory, parseYahooHistory } from '@/lib/quotes/history';
import type { History, HistoryPoint } from '@/lib/quotes/history';
import { SYMBOL, watchlistSymbols } from '@/lib/watchlist';

// 走势接口：详情页打开时由浏览器请求一个代码的一年日线收盘价。只查监控清单里的代码；
// 每个代码在服务器端缓存 1 小时（取不到缓存 5 分钟）。永远返回 200 和 JSON，取不到时 history 为 null。
// 本地预览：QUOTE_SOURCES 含 file 且设置了 HISTORY_FIXTURE_FILE 时读样例文件（不是真实数据，正式环境不要用）。

export const dynamic = 'force-dynamic';

const FAIL_CACHE_MS = 5 * 60_000;
const cache = new Map<string, { at: number; value: History | null }>();

async function load(symbol: string): Promise<History | null> {
  let points: HistoryPoint[] | null = null;
  const fixture = process.env.HISTORY_FIXTURE_FILE;
  if (fixture && (process.env.QUOTE_SOURCES ?? '').split(',').includes('file')) {
    try {
      const all = JSON.parse(readFileSync(fixture, 'utf8')) as Record<string, unknown>;
      points = parseYahooHistory(all[symbol]);
    } catch {
      points = null;
    }
  } else {
    try {
      points = await fetchYahooHistory(symbol, AbortSignal.timeout(6_000));
    } catch {
      points = null;
    }
  }
  return points ? { symbol, points, source: 'yahoo-chart', fetchedAt: new Date().toISOString() } : null;
}

export async function GET(request: Request): Promise<Response> {
  const asked = (new URL(request.url).searchParams.get('symbol') ?? '').trim().toUpperCase();
  const list = watchlistSymbols();
  if (!SYMBOL.test(asked) || (list && !list.has(asked))) {
    return Response.json({ history: null, error: '不在监控清单里的代码' }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const upstream = list?.get(asked) ?? asked;
  const hit = cache.get(upstream);
  let value: History | null;
  if (hit && Date.now() - hit.at < (hit.value ? HISTORY_CACHE_MS : FAIL_CACHE_MS)) {
    value = hit.value;
  } else {
    value = await load(upstream);
    cache.set(upstream, { at: Date.now(), value });
  }
  const seconds = (value ? HISTORY_CACHE_MS : FAIL_CACHE_MS) / 1000;
  return Response.json(
    { history: value ? { ...value, symbol: asked } : null },
    { headers: { 'Cache-Control': `public, s-maxage=${seconds}, stale-while-revalidate=600` } },
  );
}
