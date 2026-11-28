'use client';

import { useEffect, useMemo, useRef, useState } from 'react';

import { pct, usd } from '@/lib/format';
import { historyStats, sliceMonths } from '@/lib/quotes/history';
import type { History, HistoryPoint } from '@/lib/quotes/history';

// 详情页的价格走势：一年日线收盘价，叠加当前击球价和退出价两条参考线。
// 单一序列，不需要图例；参考线直接标注文字。悬停显示当天收盘价和距击球价。

const RANGES = [
  { id: '3m', label: '3个月', months: 3 },
  { id: '6m', label: '6个月', months: 6 },
  { id: '1y', label: '1年', months: 12 },
] as const;
type RangeId = (typeof RANGES)[number]['id'];

const HEIGHT = 240;
const PAD = { top: 16, right: 64, bottom: 26, left: 52 };

function niceTicks(min: number, max: number, count = 4): number[] {
  const span = max - min || Math.abs(max) || 1;
  const raw = span / count;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count) ?? 10 * mag;
  const out: number[] = [];
  for (let v = Math.ceil(min / step) * step; v <= max + 1e-9; v += step) out.push(Number(v.toFixed(6)));
  return out;
}

function monthLabel(date: string): string {
  const [, m] = date.split('-');
  return `${Number(m)}月`;
}

export function PriceChart({ ticker, strikePrice, exitPrice }: { ticker: string; strikePrice: number; exitPrice: number }) {
  const [status, setStatus] = useState<'loading' | 'ready' | 'failed'>('loading');
  const [history, setHistory] = useState<History | null>(null);
  const [range, setRange] = useState<RangeId>('1y');
  const [hover, setHover] = useState<number | null>(null);
  const [width, setWidth] = useState(720);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch(`/api/history?symbol=${encodeURIComponent(ticker)}`, { signal: controller.signal })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((body: { history: History | null }) => {
        setHistory(body.history);
        setStatus(body.history ? 'ready' : 'failed');
      })
      .catch((error: unknown) => {
        if ((error as Error).name !== 'AbortError') setStatus('failed');
      });
    return () => controller.abort();
  }, [ticker]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => { if (entry) setWidth(Math.max(280, Math.round(entry.contentRect.width))); });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const months = RANGES.find((r) => r.id === range)!.months;
  const points: HistoryPoint[] = useMemo(() => (history ? sliceMonths(history.points, months) : []), [history, months]);
  const stats = useMemo(() => historyStats(points), [points]);

  const geo = useMemo(() => {
    if (points.length < 2) return null;
    const closes = points.map((p) => p.close);
    let lo = Math.min(...closes, strikePrice);
    let hi = Math.max(...closes, strikePrice);
    // 退出价离得太远时不画进图里（会把走势压扁），改在图下写明。
    const exitInside = exitPrice <= hi * 1.25;
    if (exitInside) hi = Math.max(hi, exitPrice);
    const padY = (hi - lo) * 0.06 || hi * 0.05;
    lo = Math.max(0, lo - padY);
    hi += padY;
    const plotW = width - PAD.left - PAD.right;
    const plotH = HEIGHT - PAD.top - PAD.bottom;
    const x = (i: number) => PAD.left + (i / (points.length - 1)) * plotW;
    const y = (v: number) => PAD.top + (1 - (v - lo) / (hi - lo)) * plotH;
    const path = points.map((p, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(p.close).toFixed(1)}`).join('');
    const ticks = niceTicks(lo, hi);
    const monthMarks: { i: number; label: string }[] = [];
    let prev = '';
    const every = months <= 3 ? 1 : months <= 6 ? 1 : 2;
    let n = 0;
    points.forEach((p, i) => {
      const m = p.date.slice(0, 7);
      if (m !== prev) {
        if (prev && n % every === 0) monthMarks.push({ i, label: monthLabel(p.date) });
        if (prev) n += 1;
        prev = m;
      }
    });
    return { x, y, path, ticks, monthMarks, exitInside, plotW, plotH };
  }, [points, strikePrice, exitPrice, width, months]);

  function onMove(event: React.PointerEvent<SVGRectElement>) {
    if (!geo) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const rel = (event.clientX - rect.left) / rect.width;
    setHover(Math.min(points.length - 1, Math.max(0, Math.round(rel * (points.length - 1)))));
  }

  const hp = hover !== null ? points[hover] : null;

  return (
    <section aria-labelledby="chart-h" className="card mt-6 px-4 py-4 sm:px-5" data-history-status={status}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="chart-h" className="font-serif text-xl font-semibold">
          价格走势 <span className="ml-1 font-sans text-xs font-normal text-ink-soft">每日收盘价；虚线是当前的击球价和退出价</span>
        </h2>
        <div role="group" aria-label="时间范围" className="flex gap-1">
          {RANGES.map((r) => (
            <button
              key={r.id}
              type="button"
              className={`btn text-xs ${range === r.id ? 'bg-navy text-paper' : 'text-ink'}`}
              aria-pressed={range === r.id}
              onClick={() => { setRange(r.id); setHover(null); }}
            >
              {r.label}
            </button>
          ))}
        </div>
      </div>

      <div ref={box} className="relative mt-3 w-full">
        {status === 'loading' && <p className="py-16 text-center text-sm text-ink-soft">正在取走势…</p>}
        {status === 'failed' && <p className="py-8 text-center text-sm text-amber">没有取到走势数据（来源可能限流或暂时不可用）。价格和击球价见上方。</p>}
        {status === 'ready' && geo && stats && (
          <>
            <svg width={width} height={HEIGHT} role="img" aria-label={`${ticker} 近${RANGES.find((r) => r.id === range)!.label}收盘价走势：从 ${usd(stats.first.close)} 到 ${usd(stats.last.close)}，区间最高 ${usd(stats.high.close)}、最低 ${usd(stats.low.close)}；击球价 ${usd(strikePrice)}`} className="block select-none">
              {geo.ticks.map((t) => (
                <g key={t}>
                  <line x1={PAD.left} x2={width - PAD.right} y1={geo.y(t)} y2={geo.y(t)} stroke="var(--color-rule-soft)" strokeWidth={1} />
                  <text x={PAD.left - 6} y={geo.y(t)} dy="0.32em" textAnchor="end" className="num fill-ink-soft text-[11px]">{usd(t)}</text>
                </g>
              ))}
              {geo.monthMarks.map((m) => (
                <text key={m.i} x={geo.x(m.i)} y={HEIGHT - 8} textAnchor="middle" className="fill-ink-soft text-[11px]">{m.label}</text>
              ))}
              <line x1={PAD.left} x2={width - PAD.right} y1={geo.y(strikePrice)} y2={geo.y(strikePrice)} stroke="var(--color-go)" strokeWidth={1.5} strokeDasharray="5 4" />
              <text x={width - PAD.right + 6} y={geo.y(strikePrice)} dy="0.32em" className="fill-go text-[11px] font-semibold">击球 {usd(strikePrice)}</text>
              {geo.exitInside && (
                <>
                  <line x1={PAD.left} x2={width - PAD.right} y1={geo.y(exitPrice)} y2={geo.y(exitPrice)} stroke="var(--color-avoid)" strokeWidth={1.5} strokeDasharray="5 4" />
                  <text x={width - PAD.right + 6} y={geo.y(exitPrice)} dy="0.32em" className="fill-avoid text-[11px] font-semibold">退出 {usd(exitPrice)}</text>
                </>
              )}
              <path d={geo.path} fill="none" stroke="var(--color-navy)" strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
              <circle cx={geo.x(points.length - 1)} cy={geo.y(stats.last.close)} r={4} fill="var(--color-navy)" stroke="var(--color-paper)" strokeWidth={2} />
              {hp && hover !== null && (
                <g pointerEvents="none">
                  <line x1={geo.x(hover)} x2={geo.x(hover)} y1={PAD.top} y2={HEIGHT - PAD.bottom} stroke="var(--color-edge)" strokeWidth={1} />
                  <circle cx={geo.x(hover)} cy={geo.y(hp.close)} r={4} fill="var(--color-navy)" stroke="var(--color-paper)" strokeWidth={2} />
                </g>
              )}
              <rect
                x={PAD.left}
                y={PAD.top}
                width={geo.plotW}
                height={geo.plotH}
                fill="transparent"
                onPointerMove={onMove}
                onPointerDown={onMove}
                onPointerLeave={() => setHover(null)}
                style={{ touchAction: 'pan-y' }}
              />
            </svg>
            {hp && hover !== null && (
              <div
                className="pointer-events-none absolute top-1 rounded border border-rule bg-paper px-2 py-1 text-xs shadow-sm"
                style={{ left: Math.min(Math.max(geo.x(hover) - 70, 0), width - 150) }}
                data-testid="chart-tooltip"
              >
                <span className="num text-ink-soft">{hp.date}</span>{' '}
                <strong className="num">{usd(hp.close)}</strong>{' '}
                <span className="text-ink-soft">距击球价 <span className="num">{pct((hp.close - strikePrice) / strikePrice)}</span></span>
              </div>
            )}
          </>
        )}
      </div>

      {status === 'ready' && stats && (
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 border-t border-rule-soft pt-3 text-sm sm:grid-cols-4">
          <div><dt className="text-xs text-ink-soft">区间涨跌</dt><dd className={`num ${stats.change > 0 ? 'text-up' : stats.change < 0 ? 'text-down' : ''}`}>{pct(stats.change)}</dd></div>
          <div><dt className="text-xs text-ink-soft">区间最高收盘</dt><dd className="num">{usd(stats.high.close)} <span className="text-xs text-ink-soft">{stats.high.date.slice(5)}</span></dd></div>
          <div><dt className="text-xs text-ink-soft">区间最低收盘</dt><dd className="num">{usd(stats.low.close)} <span className="text-xs text-ink-soft">{stats.low.date.slice(5)}</span></dd></div>
          <div><dt className="text-xs text-ink-soft">距区间最高</dt><dd className="num">{pct(stats.fromHigh)}</dd></div>
        </dl>
      )}
      {status === 'ready' && geo && !geo.exitInside && (
        <p className="mt-2 text-xs text-ink-soft">退出价 {usd(exitPrice)} 高出图中区间较多，没有画进图里（距最新收盘 {stats ? pct((exitPrice - stats.last.close) / stats.last.close) : '—'}）。</p>
      )}
      {status === 'ready' && (
        <p className="mt-1 text-xs text-ink-soft">来源：Yahoo Finance 公开图表接口（不是有服务承诺的正式 API），按收盘价计，不含盘中高低；服务器缓存 1 小时。击球价、退出价是当前值，历史上的调价见右下方的调价记录。</p>
      )}
    </section>
  );
}
