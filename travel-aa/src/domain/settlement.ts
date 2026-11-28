import { breakdown } from './expense';
import { currencyInfo } from './money';
import type { CurrencyCode, Expense } from './types';

export interface NetEntry {
  personId: string;
  paidMinor: number;
  owedMinor: number;
  netMinor: number;
}

export interface Transfer {
  fromId: string;
  toId: string;
  amountMinor: number;
}

export interface SettleOptions {
  rounding?: 'cent' | 'unit';
  algorithm?: 'greedy' | 'exact';
}

export interface SettlementResult {
  nets: NetEntry[];
  transfers: Transfer[];
  movedMinor: number;
  /** 精确算法下被合并的零和子集数量，用于展示「为什么是这几笔」 */
  groups: number;
}

export function computeNets(
  expenses: Expense[],
  baseCurrency: CurrencyCode,
  personIds: string[] = [],
): NetEntry[] {
  const acc = new Map<string, { paid: number; owed: number }>();
  const ensure = (id: string) => {
    let entry = acc.get(id);
    if (!entry) {
      entry = { paid: 0, owed: 0 };
      acc.set(id, entry);
    }
    return entry;
  };
  for (const id of personIds) ensure(id);

  for (const expense of expenses) {
    const { paidMinor, shares } = breakdown(expense, baseCurrency);
    ensure(expense.payerId).paid += paidMinor;
    for (const [id, share] of Object.entries(shares)) ensure(id).owed += share;
  }

  return [...acc.entries()]
    .map(([personId, { paid, owed }]) => ({
      personId,
      paidMinor: paid,
      owedMinor: owed,
      netMinor: paid - owed,
    }))
    .sort((a, b) => b.netMinor - a.netMinor || a.personId.localeCompare(b.personId));
}

/** 整元结算：把净额取整到最小单位以上，差额补到绝对值最大的一位，保证合计仍为 0 */
export function roundNets(nets: NetEntry[], unitMinor: number): NetEntry[] {
  if (unitMinor <= 1) return nets;
  const rounded = nets.map((net) => ({ ...net, netMinor: Math.round(net.netMinor / unitMinor) * unitMinor }));
  const drift = rounded.reduce((sum, net) => sum + net.netMinor, 0);
  if (drift !== 0 && rounded.length > 0) {
    const target = rounded.reduce((best, net) =>
      Math.abs(net.netMinor) > Math.abs(best.netMinor) ? net : best,
    );
    target.netMinor -= drift;
  }
  return rounded;
}

function chainGroup(entries: { personId: string; remaining: number }[]): Transfer[] {
  const creditors = entries.filter((e) => e.remaining > 0).sort((a, b) => b.remaining - a.remaining);
  const debtors = entries.filter((e) => e.remaining < 0).map((e) => ({ ...e, remaining: -e.remaining })).sort((a, b) => b.remaining - a.remaining);
  const transfers: Transfer[] = [];
  let ci = 0;
  let di = 0;
  while (ci < creditors.length && di < debtors.length) {
    const amount = Math.min(creditors[ci].remaining, debtors[di].remaining);
    if (amount > 0) {
      transfers.push({ fromId: debtors[di].personId, toId: creditors[ci].personId, amountMinor: amount });
      creditors[ci].remaining -= amount;
      debtors[di].remaining -= amount;
    }
    if (creditors[ci].remaining === 0) ci += 1;
    if (debtors[di].remaining === 0) di += 1;
  }
  return transfers;
}

export function simplifyDebtsGreedy(nets: NetEntry[]): Transfer[] {
  return chainGroup(nets.map((net) => ({ personId: net.personId, remaining: net.netMinor })));
}

/**
 * 精确最少笔数：把净额拆成尽可能多的互不相交零和子集，
 * 每个 k 人子集内部只需 k-1 笔，总笔数 = 人数 - 子集数。
 */
export function simplifyDebtsExact(nets: NetEntry[]): { transfers: Transfer[]; groups: number } {
  const active = nets.filter((net) => net.netMinor !== 0);
  const n = active.length;
  if (n === 0) return { transfers: [], groups: 0 };
  if (n > 12) return { transfers: simplifyDebtsGreedy(nets), groups: 1 };

  const values = active.map((net) => net.netMinor);
  const size = 1 << n;
  const sums = new Float64Array(size);
  for (let mask = 1; mask < size; mask += 1) {
    const low = mask & -mask;
    const index = 31 - Math.clz32(low);
    sums[mask] = sums[mask ^ low] + values[index];
  }

  const memo = new Int8Array(size).fill(-1);
  const choice = new Int32Array(size);
  const solve = (mask: number): number => {
    if (mask === 0) return 0;
    if (memo[mask] >= 0) return memo[mask];
    const low = mask & -mask;
    let best = 0;
    let bestSub = 0;
    for (let sub = mask; sub; sub = (sub - 1) & mask) {
      if ((sub & low) === 0 || sums[sub] !== 0) continue;
      const candidate = 1 + solve(mask ^ sub);
      if (candidate > best) {
        best = candidate;
        bestSub = sub;
      }
    }
    memo[mask] = best;
    choice[mask] = bestSub;
    return best;
  };

  const full = size - 1;
  const groups = solve(full);
  const transfers: Transfer[] = [];
  let mask = full;
  while (mask) {
    const sub = choice[mask] || mask;
    const members: { personId: string; remaining: number }[] = [];
    for (let i = 0; i < n; i += 1) {
      if (sub & (1 << i)) members.push({ personId: active[i].personId, remaining: values[i] });
    }
    transfers.push(...chainGroup(members));
    mask ^= sub;
  }
  return { transfers, groups: Math.max(1, groups) };
}

export function simplifyDebts(nets: NetEntry[], algorithm: 'greedy' | 'exact' = 'greedy'): Transfer[] {
  if (algorithm === 'exact') return simplifyDebtsExact(nets).transfers;
  return simplifyDebtsGreedy(nets);
}

export function settle(
  expenses: Expense[],
  baseCurrency: CurrencyCode,
  personIds: string[] = [],
  options: SettleOptions = {},
): SettlementResult {
  const unitMinor = 10 ** currencyInfo(baseCurrency).decimals;
  const raw = computeNets(expenses, baseCurrency, personIds);
  const nets = options.rounding === 'unit' ? roundNets(raw, unitMinor) : raw;
  const exact = simplifyDebtsExact(nets);
  const transfers =
    options.algorithm === 'greedy' ? simplifyDebtsGreedy(nets) : exact.transfers;
  return {
    nets,
    transfers,
    movedMinor: transfers.reduce((sum, transfer) => sum + transfer.amountMinor, 0),
    groups: options.algorithm === 'greedy' ? 1 : exact.groups,
  };
}
