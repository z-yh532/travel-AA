import { convertMinor } from './money';
import type { CurrencyCode, Expense } from './types';

export interface ExpenseBreakdown {
  paidMinor: number;
  shares: Record<string, number>;
}

export function uniqueIds(ids: string[]): string[] {
  return [...new Set(ids.filter((id) => id !== ''))];
}

/** 最大余数法：按权重分配整数分币，合计恰好等于总额 */
export function distribute(totalMinor: number, weights: number[]): number[] {
  const safe = weights.map((weight) => (Number.isFinite(weight) && weight > 0 ? weight : 0));
  const weightSum = safe.reduce((sum, weight) => sum + weight, 0);
  if (weightSum <= 0) return safe.map(() => 0);
  const exact = safe.map((weight) => (totalMinor * weight) / weightSum);
  const floors = exact.map((value) => Math.floor(value));
  let remainder = totalMinor - floors.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort((a, b) => b.fraction - a.fraction || a.index - b.index);
  for (const { index } of order) {
    if (remainder <= 0) break;
    floors[index] += 1;
    remainder -= 1;
  }
  return floors;
}

function clampToTotal(values: number[], totalMinor: number): number[] {
  const next = values.map((value) => Math.max(0, Math.round(value)));
  let diff = totalMinor - next.reduce((sum, value) => sum + value, 0);
  const order = next
    .map((value, index) => ({ value, index }))
    .sort((a, b) => b.value - a.value || a.index - b.index);
  for (const { index } of order) {
    if (diff === 0) break;
    if (diff > 0) {
      next[index] += diff;
      diff = 0;
    } else {
      const take = Math.min(next[index], -diff);
      next[index] -= take;
      diff += take;
    }
  }
  return next;
}

export function allocate(expense: Expense, totalMinor: number): Record<string, number> {
  const shares: Record<string, number> = {};
  if (expense.proxyForId) {
    shares[expense.proxyForId] = totalMinor;
    return shares;
  }
  const ids = uniqueIds(expense.participantIds);
  if (ids.length === 0) return shares;

  const mode = expense.splitMode ?? 'equal';
  if (mode === 'custom') {
    const values = clampToTotal(
      ids.map((id) => expense.sharesInput?.[id] ?? 0),
      totalMinor,
    );
    ids.forEach((id, index) => {
      shares[id] = values[index];
    });
    return shares;
  }

  const weights =
    mode === 'weight' ? ids.map((id) => expense.sharesInput?.[id] ?? 1) : ids.map(() => 1);
  const values = distribute(totalMinor, weights);
  ids.forEach((id, index) => {
    shares[id] = values[index];
  });
  return shares;
}

export function breakdown(expense: Expense, baseCurrency: CurrencyCode): ExpenseBreakdown {
  const originalMinor = expense.amountMinor + expense.tipMinor + expense.feeMinor;
  const paidMinor = convertMinor(originalMinor, expense.paidCurrency, expense.fxRate, baseCurrency);
  return { paidMinor, shares: allocate(expense, paidMinor) };
}
