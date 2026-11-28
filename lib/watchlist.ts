import { loadDataset } from './load.ts';

// 报价和走势接口共用：只允许查监控清单里的代码。代码 → 报价来源用的代码。
let symbolMap: Map<string, string> | null | undefined;

export function watchlistSymbols(): Map<string, string> | null {
  if (symbolMap === undefined) {
    try {
      symbolMap = new Map(loadDataset().tickers.map((t) => [t.ticker, t.quoteSymbol ?? t.ticker]));
    } catch {
      symbolMap = null; // 函数包里读不到数据文件时：退回到只按格式检查代码
    }
  }
  return symbolMap;
}

export const SYMBOL = /^[A-Z][A-Z0-9.]{0,7}$/;
