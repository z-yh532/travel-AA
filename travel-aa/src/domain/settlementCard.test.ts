import { describe, expect, it } from 'vitest';
import { formatMinor } from './money';
import { buildSettlementText } from './settlementCard';
import { settle } from './settlement';
import type { Expense } from './types';

const expense: Expense = {
  id: 'e1',
  groupId: 'g1',
  payerId: 'a',
  amountMinor: 30_000,
  paidCurrency: 'CNY',
  fxRate: 1,
  tipMinor: 0,
  feeMinor: 0,
  participantIds: ['a', 'b'],
  proxyForId: null,
  category: 'meal',
  note: '聚餐',
  occurredAt: 0,
};

describe('结算卡', () => {
  it('每笔转账一行，可直接发群里', () => {
    const text = buildSettlementText({
      groupName: '关西 5 日',
      baseCurrency: 'CNY',
      names: { a: '阿哲', b: '小美' },
      result: settle([expense], 'CNY', ['a', 'b']),
      format: (minor) => formatMinor(minor, 'CNY'),
    });
    expect(text).toContain('【关西 5 日】AA 结算清单');
    expect(text).toContain('小美 → 阿哲');
    expect(text).toContain('转这 1 笔就全清了。');
  });
});
