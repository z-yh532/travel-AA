import { describe, expect, it } from 'vitest';
import { DEFAULT_PREFS, type Expense, type Group, type LedgerState, type Person } from '../domain/types';
import { mergeLedgers } from './cloudSlice';

const group: Group = { id: 'grp_1', name: '露营', baseCurrency: 'CNY', memberIds: ['ppl_a', 'ppl_b'], createdAt: 1 };
const a: Person = { id: 'ppl_a', name: '阿哲', hue: 0 };
const b: Person = { id: 'ppl_b', name: '小林', hue: 1 };

const bill = (id: string, payerId: string, groupId: string | null = 'grp_1', editedAt = 0): Expense => ({
  id, groupId, payerId, amountMinor: 1000, paidCurrency: 'CNY', fxRate: 1, tipMinor: 0, feeMinor: 0,
  participantIds: ['ppl_a', 'ppl_b'], proxyForId: null, category: 'meal', note: id, occurredAt: 1, editedAt,
});

const ledger = (expenses: Expense[], extra: Partial<LedgerState> = {}): LedgerState => ({
  version: 2, rev: 1, updatedAt: 1, people: [a, b], groups: [group], expenses,
  currentPersonId: 'ppl_a', prefs: { ...DEFAULT_PREFS }, savedViews: [], budgets: {}, removed: {}, ...extra,
});

describe('多标签整账本合并', () => {
  it('两个标签各记一笔，合并后两笔都在', () => {
    const tabA = ledger([bill('exp_a', 'ppl_a', 'grp_1', 1)]);
    const tabB = ledger([bill('exp_b', 'ppl_b', 'grp_1', 2)]);
    const merged = mergeLedgers(tabA, tabB);
    expect(merged.expenses.map((item) => item.id).sort()).toEqual(['exp_a', 'exp_b']);
  });

  it('同一笔账单以 editedAt 较新者为准', () => {
    const older = ledger([bill('exp_1', 'ppl_a', 'grp_1', 1)]);
    const newer = ledger([{ ...bill('exp_1', 'ppl_b', 'grp_1', 5), amountMinor: 8888 }]);
    const merged = mergeLedgers(older, newer);
    expect(merged.expenses[0]).toMatchObject({ payerId: 'ppl_b', amountMinor: 8888 });
  });

  it('删除墓碑在另一标签不会被旧账复活', () => {
    const deleted = ledger([], { removed: { exp_1: { at: 10, groupId: 'grp_1', kind: 'delete' } } });
    const stale = ledger([bill('exp_1', 'ppl_a', 'grp_1', 1)]);
    expect(mergeLedgers(deleted, stale).expenses).toHaveLength(0);
    expect(mergeLedgers(stale, deleted).expenses).toHaveLength(0);
  });

  it('移出群组墓碑：账单转入个人账本而不是消失', () => {
    const detached = ledger([], { removed: { exp_1: { at: 10, groupId: 'grp_1', kind: 'detach' } } });
    const stale = ledger([bill('exp_1', 'ppl_a', 'grp_1', 1)]);
    for (const merged of [mergeLedgers(detached, stale), mergeLedgers(stale, detached)]) {
      expect(merged.expenses).toHaveLength(1);
      expect(merged.expenses[0].groupId).toBeNull();
    }
  });

  it('删除后重新编辑（editedAt 晚于墓碑）视为恢复', () => {
    const revived = ledger([bill('exp_1', 'ppl_a', 'grp_1', 50)]);
    const deleted = ledger([], { removed: { exp_1: { at: 10, groupId: 'grp_1', kind: 'delete' } } });
    expect(mergeLedgers(deleted, revived).expenses).toHaveLength(1);
  });

  it('个人账单与其它群组账单不受影响', () => {
    const tabA = ledger([bill('exp_personal', 'ppl_a', null), bill('exp_a', 'ppl_a', 'grp_1', 1)]);
    const tabB = ledger([bill('exp_other', 'ppl_b', 'grp_2'), bill('exp_b', 'ppl_b', 'grp_1', 2)]);
    const ids = mergeLedgers(tabA, tabB).expenses.map((item) => item.id).sort();
    expect(ids).toEqual(['exp_a', 'exp_b', 'exp_other', 'exp_personal']);
  });

  it('rev 不倒退，避免重复推送', () => {
    const local = ledger([], { rev: 9, updatedAt: 90 });
    const incoming = ledger([bill('exp_a', 'ppl_a', 'grp_1', 1)], { rev: 4, updatedAt: 40 });
    const merged = mergeLedgers(local, incoming);
    expect(merged.rev).toBe(9);
    expect(merged.updatedAt).toBe(90);
  });
});
