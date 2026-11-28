import { describe, expect, it } from 'vitest';
import type { Expense, Group, LedgerState, Person } from '../domain/types';
import { DEFAULT_PREFS } from '../domain/types';
import { extractSlice, mergeSlice, sliceKey } from './cloudSlice';

const group: Group = { id: 'grp_1', name: '火锅', baseCurrency: 'CNY', memberIds: ['ppl_a', 'ppl_b'], createdAt: 1 };
const alice: Person = { id: 'ppl_a', name: '小A', hue: 0 };
const bob: Person = { id: 'ppl_b', name: '小B', hue: 1 };
const stranger: Person = { id: 'ppl_x', name: '路人', hue: 2 };

function expense(id: string, groupId: string | null, payerId = 'ppl_a', editedAt = 0): Expense {
  return {
    id, groupId, payerId, amountMinor: 1000, paidCurrency: 'CNY', fxRate: 1, tipMinor: 0, feeMinor: 0,
    participantIds: ['ppl_a', 'ppl_b'], proxyForId: null, category: 'meal', note: id, occurredAt: 1, editedAt,
  };
}

function state(): LedgerState {
  return {
    version: 2, rev: 5, updatedAt: 100,
    people: [alice, bob, stranger],
    groups: [group],
    expenses: [expense('exp_1', 'grp_1'), expense('exp_personal', null), expense('exp_other', 'grp_2')],
    currentPersonId: 'ppl_a', prefs: { ...DEFAULT_PREFS }, savedViews: [], budgets: { '2026-11': 150000 }, removed: {},
  };
}

describe('cloudSlice', () => {
  it('只抽取目标群组相关数据，个人账单与无关成员不进入切片', () => {
    const slice = extractSlice(state(), 'grp_1');
    expect(slice.group?.id).toBe('grp_1');
    expect(slice.expenses.map((item) => item.id)).toEqual(['exp_1']);
    expect(slice.people.map((person) => person.id)).toEqual(['ppl_a', 'ppl_b']);
  });

  it('合并远端切片按 id 并集，保留个人账单、预算与其它群组', () => {
    const local = state();
    const remote = {
      group: { ...group, name: '火锅局' },
      people: [alice, { ...bob, name: '小B改' }, { id: 'ppl_c', name: '小C', hue: 3 }],
      expenses: [expense('exp_1', 'grp_1'), expense('exp_new', 'grp_1', 'ppl_b')],
    };
    const merged = mergeSlice(local, remote);
    expect(merged.groups.find((item) => item.id === 'grp_1')?.name).toBe('火锅局');
    expect(merged.expenses.filter((item) => item.groupId === 'grp_1').map((item) => item.id).sort()).toEqual(['exp_1', 'exp_new']);
    expect(merged.expenses.some((item) => item.id === 'exp_personal')).toBe(true);
    expect(merged.expenses.some((item) => item.id === 'exp_other')).toBe(true);
    expect(merged.budgets).toEqual(local.budgets);
    expect(merged.people.find((person) => person.id === 'ppl_b')?.name).toBe('小B改');
    expect(merged.people.some((person) => person.id === 'ppl_c')).toBe(true);
    expect(merged.people.some((person) => person.id === 'ppl_x')).toBe(true);
  });

  it('两台设备同时记账互不覆盖：本地独有账单不会被远端切片删掉', () => {
    const local: LedgerState = {
      ...state(),
      expenses: [expense('exp_a', 'grp_1', 'ppl_a'), expense('exp_personal', null)],
    };
    // 远端只知道自己的 exp_b，完全没见过 exp_a
    const remote = { group, people: [alice, bob], expenses: [expense('exp_b', 'grp_1', 'ppl_b')] };
    const merged = mergeSlice(local, remote);
    expect(merged.expenses.filter((item) => item.groupId === 'grp_1').map((item) => item.id).sort()).toEqual(['exp_a', 'exp_b']);
  });

  it('同一笔账单被两端修改时，editedAt 较新的一方胜出', () => {
    const local: LedgerState = { ...state(), expenses: [expense('exp_1', 'grp_1', 'ppl_a', 200)] };
    const staleRemote = { group, people: [alice], expenses: [{ ...expense('exp_1', 'grp_1', 'ppl_b', 100), amountMinor: 999 }] };
    expect(mergeSlice(local, staleRemote).expenses[0]).toMatchObject({ payerId: 'ppl_a', amountMinor: 1000 });

    const newerRemote = { group, people: [alice], expenses: [{ ...expense('exp_1', 'grp_1', 'ppl_b', 300), amountMinor: 999 }] };
    expect(mergeSlice(local, newerRemote).expenses[0]).toMatchObject({ payerId: 'ppl_b', amountMinor: 999 });
  });

  it('删除墓碑生效：远端仍带着已删账单也不会复活', () => {
    const local: LedgerState = {
      ...state(),
      expenses: [],
      removed: { exp_1: { at: 500, groupId: 'grp_1', kind: 'delete' } },
    };
    const remote = { group, people: [alice], expenses: [expense('exp_1', 'grp_1', 'ppl_a', 100)] };
    const merged = mergeSlice(local, remote);
    expect(merged.expenses.some((item) => item.id === 'exp_1')).toBe(false);
    expect(merged.removed.exp_1).toEqual({ at: 500, groupId: 'grp_1', kind: 'delete' });
  });

  it('移出群组墓碑：账单留在个人账本，不被当成删除', () => {
    const local: LedgerState = {
      ...state(),
      expenses: [],
      removed: { exp_1: { at: 500, groupId: 'grp_1', kind: 'detach' } },
    };
    const remote = { group, people: [alice], expenses: [expense('exp_1', 'grp_1', 'ppl_a', 100)] };
    const merged = mergeSlice(local, remote);
    const kept = merged.expenses.find((item) => item.id === 'exp_1');
    expect(kept?.groupId).toBeNull();
  });

  it('删除后又被编辑（编辑时间更晚）时，账单按恢复处理', () => {
    const local: LedgerState = {
      ...state(),
      expenses: [expense('exp_1', 'grp_1', 'ppl_a', 600)],
      removed: { exp_1: { at: 500, groupId: 'grp_1', kind: 'delete' } },
    };
    // 编辑晚于删除，墓碑不再发布，也不会把账单藏掉
    expect(extractSlice(local, 'grp_1').removed).toEqual({});
    const merged = mergeSlice({ ...local, expenses: [] }, { group, people: [alice], expenses: [expense('exp_1', 'grp_1', 'ppl_a', 600)] });
    expect(merged.expenses.some((item) => item.id === 'exp_1')).toBe(true);
  });

  it('内容指纹与字段/数组顺序无关，且覆盖 editedAt', () => {
    const a = extractSlice(state(), 'grp_1');
    const b = {
      group: { ...group, memberIds: ['ppl_b', 'ppl_a'] },
      people: [bob, alice],
      expenses: a.expenses.map((item) => ({ ...item, participantIds: ['ppl_b', 'ppl_a'] })),
    };
    expect(sliceKey(a)).toBe(sliceKey(b));
    const changed = { ...a, expenses: [{ ...a.expenses[0], amountMinor: 2000 }] };
    expect(sliceKey(a)).not.toBe(sliceKey(changed));
    const edited = { ...a, expenses: [{ ...a.expenses[0], editedAt: 7 }] };
    expect(sliceKey(a)).not.toBe(sliceKey(edited));
  });

  it('远端没有该群组时原样返回', () => {
    const local = state();
    expect(mergeSlice(local, { group: null, people: [], expenses: [] })).toBe(local);
  });
});
