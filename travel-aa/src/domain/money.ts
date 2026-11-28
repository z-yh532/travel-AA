import type { CurrencyCode } from './types';

export interface CurrencyInfo {
  code: CurrencyCode;
  symbol: string;
  decimals: number;
}

const FALLBACK: CurrencyInfo = { code: 'XXX', symbol: '', decimals: 2 };

export const CURRENCIES: Record<CurrencyCode, CurrencyInfo> = {
  CNY: { code: 'CNY', symbol: '¥', decimals: 2 },
  USD: { code: 'USD', symbol: '$', decimals: 2 },
  EUR: { code: 'EUR', symbol: '€', decimals: 2 },
  GBP: { code: 'GBP', symbol: '£', decimals: 2 },
  HKD: { code: 'HKD', symbol: 'HK$', decimals: 2 },
  THB: { code: 'THB', symbol: '฿', decimals: 2 },
  SGD: { code: 'SGD', symbol: 'S$', decimals: 2 },
  JPY: { code: 'JPY', symbol: 'JP¥', decimals: 0 },
  KRW: { code: 'KRW', symbol: '₩', decimals: 0 },
  VND: { code: 'VND', symbol: '₫', decimals: 0 },
};

export function currencyInfo(code: CurrencyCode): CurrencyInfo {
  return CURRENCIES[code] ?? { ...FALLBACK, code };
}

export function roundHalfUp(value: number): number {
  return value < 0 ? -Math.round(-value) : Math.round(value);
}

/** 输入框里的金额文本 -> 最小货币单位整数；非法输入返回 null */
export function parseAmount(text: string, code: CurrencyCode): number | null {
  const trimmed = text.trim().replace(/,/g, '');
  if (!/^\d*(\.\d*)?$/.test(trimmed) || trimmed === '' || trimmed === '.') return null;
  const value = Number(trimmed);
  if (!Number.isFinite(value)) return null;
  return roundHalfUp(value * 10 ** currencyInfo(code).decimals);
}

export function formatMinor(minor: number, code: CurrencyCode): string {
  const { symbol, decimals } = currencyInfo(code);
  // 最小货币单位必须是整数；CountUp 逐帧动画会传入小数，先取整避免分位拼接出现 ¥1,187.0.5 这类乱码
  const rounded = roundHalfUp(minor);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  const scaled = decimals === 0 ? String(abs) : String(Math.floor(abs / 10 ** decimals));
  const fraction = decimals === 0 ? '' : String(abs % 10 ** decimals).padStart(decimals, '0');
  const grouped = scaled.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${sign}${symbol}${grouped}${fraction ? `.${fraction}` : ''}`;
}

/** 按汇率折算到结算本币，结果四舍五入到本币最小单位 */
export function convertMinor(
  minor: number,
  from: CurrencyCode,
  rate: number,
  to: CurrencyCode,
): number {
  if (rate <= 0) return minor;
  const value = minor / 10 ** currencyInfo(from).decimals;
  return roundHalfUp(value * rate * 10 ** currencyInfo(to).decimals);
}
