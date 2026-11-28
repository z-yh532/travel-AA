import { describe, expect, it } from 'vitest';
import { DEFAULT_FILTER, DEFAULT_PREFS, type Expense, type Group, type LedgerState, type Person } from '../domain/types';
import { filterPaidEntries, groupByDay, monthStats, personalEntriesOfMonth, sumByCurrency } from './selectors';

const me: Person = { id: 'p1', name: '我', hue: 0 };
const wang: Person = { id: 'p2', name: '小王', hue: 1 };
const ts = (day: number) => new Date(2026, 10, day, 12, 0, 0).getTime();

function expense(input: Partial<Expense> & { id: string }): Expense {
  return {
    kind: 'expense',
    groupId: null,
    payerId: me.id,
    amountMinor: 0,
    paidCurrency: 'CNY',
    fxRate: 1,
    tipMinor: 0,
    feeMinor: 0,
    participantIds: [me.id],
    proxyForId: null,
    category: 'food',
    note: '',
    occurredAt: ts(10),
    splitMode: 'equal',
    ...input,
  };
}

function group(input: Partial<Group> & { id: string }): Group {
  return {
    name: '群',
    baseCurrency: 'CNY',
    memberIds: [me.id, wang.id],
    createdAt: ts(1),
    ...input,
  };
}

function stateWith(expenses: Expense[], groups: Group[] = [group({ id: 'g1' })]): LedgerState {
  return {
    version: 2,
    rev: 1,
    updatedAt: ts(10),
    people: [me, wang],
    groups,
    expenses,
    currentPersonId: me.id,
    prefs: { ...DEFAULT_PREFS },
    savedViews: [],
    budgets: {},
    removed: {},
  };
}

describe('personalEntriesOfMonth', () => {
  it('只收我付出去的账，AA 群单按我付的整单计', () => {
    const state = stateWith([
      expense({ id: 'daily-me', amountMinor: 1000 }),
      expense({ id: 'daily-wang', payerId: wang.id, participantIds: [wang.id], amountMinor: 9999 }),
      expense({ id: 'daily-wang-me', payerId: wang.id, participantIds: [me.id, wang.id], amountMinor: 8888 }),
      expense({ id: 'aa-i-paid', groupId: 'g1', payerId: me.id, amountMinor: 30000, participantIds: [me.id, wang.id] }),
      expense({ id: 'aa-wang-paid', groupId: 'g1', payerId: wang.id, amountMinor: 5000, participantIds: [me.id, wang.id] }),
      expense({ id: 'aa-proxy-out', groupId: 'g1', payerId: me.id, amountMinor: 2000, participantIds: [wang.id], proxyForId: wang.id }),
      expense({ id: 'aa-not-member', groupId: 'g2', payerId: me.id, amountMinor: 8000, participantIds: [me.id, wang.id] }),
    ], [group({ id: 'g1' }), group({ id: 'g2', memberIds: [wang.id] })]);

    const entries = personalEntriesOfMonth(state, '2026-11');
    expect(entries.map((entry) => entry.id).sort()).toEqual(['aa-i-paid', 'aa-not-member', 'aa-proxy-out', 'daily-me']);
    const split = entries.find((entry) => entry.id === 'aa-i-paid');
    expect(split?.minor).toBe(30000);
    expect(split?.aa?.groupName).toBe('群');
    expect(entries.find((entry) => entry.id === 'daily-me')?.aa).toBeNull();
  });

  it('外币群组按群组本币列示，不混进人民币合计', () => {
    const state = stateWith(
      [
        expense({ id: 'daily-me', amountMinor: 1000 }),
        expense({ id: 'aa-jpy', groupId: 'gjp', payerId: me.id, amountMinor: 3000, paidCurrency: 'JPY', participantIds: [me.id, wang.id] }),
      ],
      [group({ id: 'gjp', baseCurrency: 'JPY' })],
    );
    const stats = monthStats(state, '2026-11');
    expect(stats.expenseMinor).toBe(1000);
    expect(stats.aaCount).toBe(1);
    expect(stats.foreignAA).toEqual([{ currency: 'JPY', expenseMinor: 3000, incomeMinor: 0, count: 1 }]);
  });

  it('我垫付的 AA 退款按整单计收入', () => {
    const state = stateWith([
      expense({ id: 'aa-refund', kind: 'income', groupId: 'g1', payerId: me.id, amountMinor: 1000, participantIds: [me.id, wang.id] }),
    ]);
    const stats = monthStats(state, '2026-11');
    expect(stats.incomeMinor).toBe(1000);
    expect(stats.expenseMinor).toBe(0);
  });

  it('跨月账单不串月', () => {
    const state = stateWith([expense({ id: 'oct', occurredAt: ts(1) - 86400000 * 10, amountMinor: 100 })]);
    expect(personalEntriesOfMonth(state, '2026-11')).toEqual([]);
  });
});

describe('filterPaidEntries', () => {
  it('只看我付出去的账：AA 群单按我付的整单金额，不按我应承担的分摊', () => {
    const state = stateWith([
      expense({ id: 'mine', amountMinor: 1200, occurredAt: ts(10) }),
      expense({ id: 'others-daily', payerId: wang.id, participantIds: [wang.id], amountMinor: 9999, occurredAt: ts(10) }),
      expense({ id: 'aa-i-paid', groupId: 'g1', payerId: me.id, amountMinor: 30000, participantIds: [me.id, wang.id], occurredAt: ts(11) }),
      expense({ id: 'aa-wang-paid', groupId: 'g1', payerId: wang.id, amountMinor: 5000, participantIds: [me.id, wang.id], occurredAt: ts(12) }),
    ]);
    const rows = filterPaidEntries(state, { ...DEFAULT_FILTER });
    expect(rows.map((row) => row.id)).toEqual(['aa-i-paid', 'mine']);
    const aaRow = rows.find((row) => row.id === 'aa-i-paid');
    expect(aaRow?.aa?.groupName).toBe('群');
    expect(aaRow?.minor).toBe(30000);
  });

  it('按账本筛选可以只看某个群里我付的账', () => {
    const state = stateWith([
      expense({ id: 'mine', amountMinor: 1200 }),
      expense({ id: 'aa-mine', groupId: 'g1', payerId: me.id, amountMinor: 30000, participantIds: [me.id, wang.id] }),
    ]);
    expect(filterPaidEntries(state, { ...DEFAULT_FILTER, groupId: 'g1' }).map((row) => row.id)).toEqual(['aa-mine']);
    expect(filterPaidEntries(state, { ...DEFAULT_FILTER, groupId: 'none' }).map((row) => row.id)).toEqual(['mine']);
  });
});

describe('sumByCurrency / groupByDay', () => {
  it('人民币优先，其余按币种字母序', () => {
    const state = stateWith(
      [
        expense({ id: 'a', amountMinor: 100 }),
        expense({ id: 'b', groupId: 'gjp', paidCurrency: 'JPY', payerId: me.id, amountMinor: 3000, participantIds: [me.id, wang.id] }),
      ],
      [group({ id: 'gjp', baseCurrency: 'JPY' })],
    );
    const sums = sumByCurrency(personalEntriesOfMonth(state, '2026-11'));
    expect(sums.map((sum) => sum.currency)).toEqual(['CNY', 'JPY']);
  });

  it('按天分组且天内保持时间倒序', () => {
    const state = stateWith([
      expense({ id: 'd10a', occurredAt: ts(10), amountMinor: 100 }),
      expense({ id: 'd10b', occurredAt: ts(10) + 3600000, amountMinor: 200 }),
      expense({ id: 'd9', occurredAt: ts(9), amountMinor: 300 }),
    ]);
    const days = groupByDay(personalEntriesOfMonth(state, '2026-11'));
    expect(days.map((day) => day.dayKey)).toEqual(['2026-11-10', '2026-11-09']);
    expect(days[0].items.map((item) => item.id)).toEqual(['d10b', 'd10a']);
  });
});