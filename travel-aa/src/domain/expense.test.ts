import { describe, expect, it } from 'vitest';
import { allocate, breakdown } from './expense';
import type { Expense } from './types';

function makeExpense(patch: Partial<Expense> = {}): Expense {
  return {
    id: 'e1',
    groupId: 'g1',
    payerId: 'a',
    amountMinor: 30_000,
    paidCurrency: 'CNY',
    fxRate: 1,
    tipMinor: 0,
    feeMinor: 0,
    participantIds: ['a', 'b', 'c'],
    proxyForId: null,
    category: 'meal',
    note: '',
    occurredAt: 0,
    ...patch,
  };
}

describe('expense 分摊', () => {
  it('均摊时把除不尽的分币摊给前几位', () => {
    const shares = allocate(makeExpense(), 1000);
    expect(shares).toEqual({ a: 334, b: 333, c: 333 });
    expect(Object.values(shares).reduce((x, y) => x + y, 0)).toBe(1000);
  });

  it('小费与手续费计入垫付总额', () => {
    const { paidMinor } = breakdown(makeExpense({ amountMinor: 2000, tipMinor: 500, feeMinor: 100 }), 'CNY');
    expect(paidMinor).toBe(2600);
  });

  it('代付整笔归被垫付人，不均摊', () => {
    const { paidMinor, shares } = breakdown(
      makeExpense({ amountMinor: 36_000, proxyForId: 'd', participantIds: ['a', 'b', 'c'] }),
      'CNY',
    );
    expect(shares).toEqual({ d: paidMinor });
  });

  it('外币账单折算后再分摊', () => {
    const { paidMinor, shares } = breakdown(
      makeExpense({ amountMinor: 15_000, paidCurrency: 'JPY', fxRate: 0.048 }),
      'CNY',
    );
    expect(paidMinor).toBe(72_000);
    expect(Object.values(shares).reduce((x, y) => x + y, 0)).toBe(72_000);
  });

  it('按权重分摊，合计恰好等于总额', () => {
    const expense = makeExpense({ splitMode: 'weight', sharesInput: { a: 1.4, b: 1, c: 1 } });
    const shares = allocate(expense, 10_000);
    expect(shares).toEqual({ a: 4118, b: 2941, c: 2941 });
    expect(Object.values(shares).reduce((x, y) => x + y, 0)).toBe(10_000);
  });

  it('自定义金额按输入分配', () => {
    const expense = makeExpense({
      splitMode: 'custom',
      sharesInput: { a: 40_000, b: 30_000, c: 30_000 },
    });
    expect(allocate(expense, 100_000)).toEqual({ a: 40_000, b: 30_000, c: 30_000 });
  });

  it('自定义金额与总额不符时自动校正到总额', () => {
    const expense = makeExpense({
      splitMode: 'custom',
      sharesInput: { a: 90_000, b: 90_000, c: 90_000 },
    });
    const shares = allocate(expense, 100_000);
    expect(Object.values(shares).reduce((x, y) => x + y, 0)).toBe(100_000);
    expect(Object.values(shares).every((value) => value >= 0)).toBe(true);
  });
});
