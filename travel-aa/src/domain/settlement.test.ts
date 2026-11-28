import { describe, expect, it } from 'vitest';
import { buildTravelDemoState } from '../store/demo';
import { computeNets, roundNets, settle, simplifyDebts, simplifyDebtsExact, type NetEntry } from './settlement';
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

function applyTransfers(nets: NetEntry[], transfers: { fromId: string; toId: string; amountMinor: number }[]) {
  const map = new Map(nets.map((net) => [net.personId, net.netMinor]));
  for (const transfer of transfers) {
    map.set(transfer.fromId, (map.get(transfer.fromId) ?? 0) + transfer.amountMinor);
    map.set(transfer.toId, (map.get(transfer.toId) ?? 0) - transfer.amountMinor);
  }
  return map;
}

describe('净额计算', () => {
  it('所有人净额合计为 0', () => {
    const nets = computeNets([makeExpense(), makeExpense({ id: 'e2', payerId: 'b', amountMinor: 12_000 })], 'CNY', [
      'a',
      'b',
      'c',
    ]);
    expect(nets.reduce((sum, net) => sum + net.netMinor, 0)).toBe(0);
  });

  it('正数是别人欠他，负数是他欠别人', () => {
    const nets = computeNets([makeExpense()], 'CNY', ['a', 'b', 'c']);
    const byId = Object.fromEntries(nets.map((net) => [net.personId, net.netMinor]));
    expect(byId).toEqual({ a: 20_000, b: -10_000, c: -10_000 });
  });
});

describe('债务简化', () => {
  it('转账笔数不超过人数 - 1，且转完全部结清', () => {
    const nets = computeNets([makeExpense()], 'CNY', ['a', 'b', 'c']);
    const transfers = simplifyDebts(nets);
    expect(transfers).toHaveLength(2);
    for (const [, value] of applyTransfers(nets, transfers)) expect(value).toBe(0);
  });

  it('已结清时不产生转账', () => {
    expect(simplifyDebts([{ personId: 'a', paidMinor: 0, owedMinor: 0, netMinor: 0 }])).toEqual([]);
  });

  it('示例数据可完整清账', () => {
    const state = buildTravelDemoState();
    const group = state.groups[0];
    const result = settle(state.expenses, group.baseCurrency, group.memberIds);
    expect(result.nets.reduce((sum, net) => sum + net.netMinor, 0)).toBe(0);
    expect(result.transfers.length).toBeLessThanOrEqual(group.memberIds.length - 1);
    for (const [, value] of applyTransfers(result.nets, result.transfers)) expect(value).toBe(0);
  });

  it('精确算法找到最少笔数：可拆零和子集时优于贪心', () => {
    const nets: NetEntry[] = [5, -3, -2, 4, -4].map((value, index) => ({
      personId: `p${index}`,
      paidMinor: 0,
      owedMinor: 0,
      netMinor: value * 100,
    }));
    const greedy = simplifyDebts(nets, 'greedy');
    const exact = simplifyDebtsExact(nets);
    expect(greedy).toHaveLength(4);
    expect(exact.transfers).toHaveLength(3);
    expect(exact.groups).toBe(2);
    for (const [, value] of applyTransfers(nets, exact.transfers)) expect(value).toBe(0);
  });

  it('settle 支持整元取整且合计仍为 0', () => {
    const state = buildTravelDemoState();
    const group = state.groups[0];
    const result = settle(state.expenses, group.baseCurrency, group.memberIds, {
      rounding: 'unit',
      algorithm: 'exact',
    });
    expect(result.nets.reduce((sum, net) => sum + net.netMinor, 0)).toBe(0);
    expect(result.nets.every((net) => net.netMinor % 100 === 0)).toBe(true);
    for (const [, value] of applyTransfers(result.nets, result.transfers)) expect(value).toBe(0);
  });
});

describe('整元取整', () => {
  it('把取整漂移补到绝对值最大的一位，保证合计为 0', () => {
    const nets: NetEntry[] = [1234, -567, -667].map((value, index) => ({
      personId: `p${index}`,
      paidMinor: 0,
      owedMinor: 0,
      netMinor: value,
    }));
    const rounded = roundNets(nets, 100);
    expect(rounded.reduce((sum, net) => sum + net.netMinor, 0)).toBe(0);
    expect(rounded.every((net) => net.netMinor % 100 === 0)).toBe(true);
  });
});
