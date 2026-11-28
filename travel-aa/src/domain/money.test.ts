import { describe, expect, it } from 'vitest';
import { convertMinor, formatMinor, parseAmount } from './money';

describe('money', () => {
  it('按小数位解析金额', () => {
    expect(parseAmount('240.5', 'CNY')).toBe(24_050);
    expect(parseAmount('5000', 'JPY')).toBe(5000);
    expect(parseAmount('1,280.00', 'CNY')).toBe(128_000);
    expect(parseAmount('abc', 'CNY')).toBeNull();
    expect(parseAmount('', 'CNY')).toBeNull();
  });

  it('外币按汇率折算本币', () => {
    // 文档示例：5000 日元 × 0.048 = ¥240
    expect(convertMinor(5000, 'JPY', 0.048, 'CNY')).toBe(24_000);
    expect(convertMinor(12_800, 'CNY', 1, 'CNY')).toBe(12_800);
  });

  it('格式化保留货币小数位', () => {
    expect(formatMinor(24_000, 'CNY')).toBe('¥240.00');
    expect(formatMinor(-36_000, 'CNY')).toBe('-¥360.00');
    expect(formatMinor(15_000, 'JPY')).toBe('JP¥15,000');
  });

  it('小数入参先取整，不出现重复小数分隔符', () => {
    // CountUp 逐帧动画会传入小数，这些值都不得出现 ¥1,187.0.5 之类乱码
    expect(formatMinor(118_700.5, 'CNY')).toBe('¥1,187.01');
    expect(formatMinor(999.9, 'CNY')).toBe('¥10.00');
    expect(formatMinor(11_870.25, 'CNY')).toBe('¥118.70');
    expect(formatMinor(15_000.6, 'JPY')).toBe('JP¥15,001');
  });
});
