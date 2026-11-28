// 价格走势：Yahoo Finance 公开图表接口的一年日线收盘价（不需要密钥，不改请求头）。
// 只用于详情页的走势图；和报价一样，不是有服务承诺的正式 API，取不到时页面写明“没有取到走势”。
// 2026-11-28：报价接口在 Vercel 上实测能取到（见 docs/PROGRESS.md），走势接口用同一个主机。

export type HistoryPoint = { date: string; close: number };

export type History = {
  symbol: string;
  points: HistoryPoint[];
  source: 'yahoo-chart';
  fetchedAt: string;
};

export const HISTORY_CACHE_MS = 60 * 60_000;

type YahooResult = {
  meta?: { gmtoffset?: number };
  timestamp?: unknown[];
  indicators?: { quote?: { close?: unknown[] }[] };
};

/** 解析 range=1y&interval=1d 的返回：按交易所当地日期给出每日收盘价，跳过空值；同一天只留最后一个。 */
export function parseYahooHistory(body: unknown): HistoryPoint[] | null {
  const result = (body as { chart?: { result?: YahooResult[] } })?.chart?.result?.[0];
  const stamps = result?.timestamp;
  const closes = result?.indicators?.quote?.[0]?.close;
  if (!Array.isArray(stamps) || !Array.isArray(closes)) return null;
  const offset = typeof result?.meta?.gmtoffset === 'number' ? result.meta.gmtoffset : 0;
  const byDate = new Map<string, number>();
  stamps.forEach((ts, i) => {
    const close = closes[i];
    if (typeof ts !== 'number' || typeof close !== 'number' || !Number.isFinite(close) || close <= 0) return;
    byDate.set(new Date((ts + offset) * 1000).toISOString().slice(0, 10), Math.round(close * 10000) / 10000);
  });
  const points = [...byDate].map(([date, close]) => ({ date, close })).sort((a, b) => a.date.localeCompare(b.date));
  return points.length >= 2 ? points : null;
}

export async function fetchYahooHistory(symbol: string, signal: AbortSignal): Promise<HistoryPoint[] | null> {
  const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=1y`;
  const response = await fetch(url, { signal, headers: { accept: 'application/json' }, cache: 'no-store' });
  if (!response.ok) return null;
  return parseYahooHistory(await response.json());
}

export type HistoryStats = {
  first: HistoryPoint;
  last: HistoryPoint;
  high: HistoryPoint;
  low: HistoryPoint;
  /** 区间涨跌（小数） */
  change: number;
  /** 最新收盘距区间最高收盘（小数，≤ 0） */
  fromHigh: number;
};

/** 区间统计，全部按收盘价算（不是盘中最高最低）。 */
export function historyStats(points: HistoryPoint[]): HistoryStats | null {
  if (points.length < 2) return null;
  const first = points[0]!;
  const last = points[points.length - 1]!;
  let high = first;
  let low = first;
  for (const p of points) {
    if (p.close > high.close) high = p;
    if (p.close < low.close) low = p;
  }
  return { first, last, high, low, change: (last.close - first.close) / first.close, fromHigh: (last.close - high.close) / high.close };
}

/** 取最近 N 个月的点（按日历月往回数，以最后一个点的日期为准）。 */
export function sliceMonths(points: HistoryPoint[], months: number): HistoryPoint[] {
  if (points.length === 0) return points;
  const end = new Date(`${points[points.length - 1]!.date}T00:00:00Z`);
  end.setUTCMonth(end.getUTCMonth() - months);
  const from = end.toISOString().slice(0, 10);
  return points.filter((p) => p.date >= from);
}
