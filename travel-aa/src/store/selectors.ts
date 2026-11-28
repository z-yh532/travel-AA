import { breakdown } from '../domain/expense';
import { formatMinor } from '../domain/money';
import { settle, type SettlementResult } from '../domain/settlement';
import {
  CATEGORY_LABELS,
  CATEGORY_ORDER,
  kindOf,
  type Expense,
  type ExpenseCategory,
  type ExpenseFilter,
  type Group,
  type LedgerState,
  type Person,
  type TxnKind,
} from '../domain/types';

export function personNames(people: Person[]): Record<string, string> {
  return Object.fromEntries(people.map((person) => [person.id, person.name]));
}

export function personById(state: LedgerState, id: string): Person | undefined {
  return state.people.find((person) => person.id === id);
}

export function groupById(state: LedgerState, id: string | null): Group | undefined {
  return id ? state.groups.find((group) => group.id === id) : undefined;
}

export function currencyOf(state: LedgerState, expense: Expense): string {
  return groupById(state, expense.groupId)?.baseCurrency ?? 'CNY';
}

export function baseText(minor: number, currency: string): string {
  return formatMinor(minor, currency);
}

export function expenseBaseTotal(expense: Expense, baseCurrency: string): number {
  return breakdown(expense, baseCurrency).paidMinor;
}

export function expensesOfGroup(state: LedgerState, groupId: string): Expense[] {
  return state.expenses.filter((expense) => expense.groupId === groupId);
}

export function settlementFor(state: LedgerState, group: Group): SettlementResult {
  return settle(expensesOfGroup(state, group.id), group.baseCurrency, group.memberIds, {
    rounding: state.prefs.rounding,
    algorithm: state.prefs.algorithm,
  });
}

export function filterExpenses(state: LedgerState, filter: ExpenseFilter): Expense[] {
  const names = personNames(state.people);
  const query = filter.query.trim().toLowerCase();
  const rows = state.expenses.filter((expense) => {
    if (filter.category !== 'all' && expense.category !== filter.category) return false;
    if (filter.payerId !== 'all' && expense.payerId !== filter.payerId) return false;
    if (filter.currency !== 'all' && expense.paidCurrency !== filter.currency) return false;
    if (filter.groupId === 'none' && expense.groupId !== null) return false;
    if (filter.groupId !== 'all' && filter.groupId !== 'none' && expense.groupId !== filter.groupId) return false;
    if (!query) return true;
    const haystack = [
      expense.note,
      CATEGORY_LABELS[expense.category],
      names[expense.payerId] ?? '',
      expense.paidCurrency,
      formatMinor(expenseBaseTotal(expense, currencyOf(state, expense)), currencyOf(state, expense)),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });

  const amount = (expense: Expense) => expenseBaseTotal(expense, currencyOf(state, expense));
  const sorted = [...rows];
  switch (filter.sort) {
    case 'date-asc':
      sorted.sort((a, b) => a.occurredAt - b.occurredAt);
      break;
    case 'amount-desc':
      sorted.sort((a, b) => amount(b) - amount(a));
      break;
    case 'amount-asc':
      sorted.sort((a, b) => amount(a) - amount(b));
      break;
    case 'payer':
      sorted.sort((a, b) => (names[a.payerId] ?? '').localeCompare(names[b.payerId] ?? '', 'zh'));
      break;
    case 'manual':
      break;
    default:
      sorted.sort((a, b) => b.occurredAt - a.occurredAt);
  }
  return sorted;
}

export interface CategorySlice {
  category: ExpenseCategory;
  minor: number;
  count: number;
}

export interface TripStats {
  totalMinor: number;
  count: number;
  perCategory: CategorySlice[];
  perPerson: { personId: string; paidMinor: number; shareMinor: number }[];
  firstDay: number;
  lastDay: number;
  foreignCount: number;
  proxyCount: number;
}

export function tripStats(state: LedgerState, group: Group | null): TripStats {
  const rows = group ? expensesOfGroup(state, group.id) : state.expenses;
  const currency = group?.baseCurrency ?? 'CNY';
  const perCategory = new Map<ExpenseCategory, CategorySlice>();
  const perPerson = new Map<string, { paidMinor: number; shareMinor: number }>();
  let totalMinor = 0;
  let firstDay = Number.POSITIVE_INFINITY;
  let lastDay = 0;
  let foreignCount = 0;
  let proxyCount = 0;

  for (const expense of rows) {
    if (kindOf(expense) === 'income') continue;
    const { paidMinor, shares } = breakdown(expense, currency);
    totalMinor += paidMinor;
    firstDay = Math.min(firstDay, expense.occurredAt);
    lastDay = Math.max(lastDay, expense.occurredAt);
    if (expense.paidCurrency !== currency) foreignCount += 1;
    if (expense.proxyForId) proxyCount += 1;
    const slice = perCategory.get(expense.category) ?? { category: expense.category, minor: 0, count: 0 };
    slice.minor += paidMinor;
    slice.count += 1;
    perCategory.set(expense.category, slice);
    const payer = perPerson.get(expense.payerId) ?? { paidMinor: 0, shareMinor: 0 };
    payer.paidMinor += paidMinor;
    perPerson.set(expense.payerId, payer);
    for (const [id, share] of Object.entries(shares)) {
      const entry = perPerson.get(id) ?? { paidMinor: 0, shareMinor: 0 };
      entry.shareMinor += share;
      perPerson.set(id, entry);
    }
  }

  return {
    totalMinor,
    count: rows.length,
    perCategory: CATEGORY_ORDER.map((category) => perCategory.get(category)).filter(
      (slice): slice is CategorySlice => Boolean(slice),
    ),
    perPerson: [...perPerson.entries()].map(([personId, value]) => ({ personId, ...value })),
    firstDay: Number.isFinite(firstDay) ? firstDay : Date.now(),
    lastDay,
    foreignCount,
    proxyCount,
  };
}

/* ---------- 日常月度记账 ---------- */

export function monthKeyOf(ts: number): string {
  const d = new Date(ts);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function currentMonthKey(): string {
  return monthKeyOf(Date.now());
}

export function shiftMonthKey(key: string, delta: number): string {
  const [y, m] = key.split('-').map(Number);
  return monthKeyOf(new Date(y, m - 1 + delta, 1).getTime());
}

export function monthLabel(key: string): string {
  const [y, m] = key.split('-').map(Number);
  return `${y}年${m}月`;
}

/** 统一口径：只算我付出去的账；AA 群账单按我实际支付的整单金额计（群组本币），别人付的不进个人账 */
export interface PersonalEntry {
  id: string;
  occurredAt: number;
  category: ExpenseCategory;
  note: string;
  kind: TxnKind;
  minor: number;
  currency: string;
  aa: { groupId: string; groupName: string } | null;
}

export type PaidEntry = PersonalEntry;

function entryOf(state: LedgerState, expense: Expense, me: string): PersonalEntry | null {
  if (expense.payerId !== me) return null;
  const base = {
    id: expense.id,
    occurredAt: expense.occurredAt,
    category: expense.category,
    note: expense.note,
    kind: kindOf(expense),
  };
  if (expense.groupId === null) {
    return {
      ...base,
      minor: expense.amountMinor + expense.tipMinor + expense.feeMinor,
      currency: expense.paidCurrency,
      aa: null,
    };
  }
  const group = groupById(state, expense.groupId);
  if (!group) return null;
  return {
    ...base,
    minor: breakdown(expense, group.baseCurrency).paidMinor,
    currency: group.baseCurrency,
    aa: { groupId: group.id, groupName: group.name },
  };
}

/** 全部月份的个人账条目：我付的日常收支 + 我付的 AA 整单（群组本币） */
export function personalEntries(state: LedgerState): PersonalEntry[] {
  const me = state.currentPersonId;
  if (!me) return [];
  const entries: PersonalEntry[] = [];
  for (const expense of state.expenses) {
    const entry = entryOf(state, expense, me);
    if (entry) entries.push(entry);
  }
  return entries.sort((a, b) => b.occurredAt - a.occurredAt);
}

export function personalEntriesOfMonth(state: LedgerState, key: string): PersonalEntry[] {
  return personalEntries(state).filter((entry) => monthKeyOf(entry.occurredAt) === key);
}

export function paidEntries(state: LedgerState): PaidEntry[] {
  return personalEntries(state);
}

/** 账单明细的筛选：口径与个人账一致，只列我付出去的账 */
export function filterPaidEntries(state: LedgerState, filter: ExpenseFilter): PaidEntry[] {
  const query = filter.query.trim().toLowerCase();
  const rows = paidEntries(state).filter((entry) => {
    if (filter.category !== 'all' && entry.category !== filter.category) return false;
    if (filter.currency !== 'all' && entry.currency !== filter.currency) return false;
    if (filter.groupId === 'none' && entry.aa) return false;
    if (filter.groupId !== 'all' && filter.groupId !== 'none' && entry.aa?.groupId !== filter.groupId) return false;
    if (!query) return true;
    const haystack = [
      entry.note,
      CATEGORY_LABELS[entry.category],
      entry.currency,
      formatMinor(entry.minor, entry.currency),
      entry.aa?.groupName ?? '',
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(query);
  });

  const sorted = [...rows];
  switch (filter.sort) {
    case 'date-asc':
      sorted.sort((a, b) => a.occurredAt - b.occurredAt);
      break;
    case 'amount-desc':
      sorted.sort((a, b) => b.minor - a.minor);
      break;
    case 'amount-asc':
      sorted.sort((a, b) => a.minor - b.minor);
      break;
    case 'manual':
      break;
    default:
      sorted.sort((a, b) => b.occurredAt - a.occurredAt);
  }
  return sorted;
}

export interface CurrencySum {
  currency: string;
  expenseMinor: number;
  incomeMinor: number;
  count: number;
}

export function sumByCurrency(entries: PersonalEntry[]): CurrencySum[] {
  const map = new Map<string, CurrencySum>();
  for (const entry of entries) {
    const sum = map.get(entry.currency) ?? { currency: entry.currency, expenseMinor: 0, incomeMinor: 0, count: 0 };
    if (entry.kind === 'income') sum.incomeMinor += entry.minor;
    else sum.expenseMinor += entry.minor;
    sum.count += 1;
    map.set(entry.currency, sum);
  }
  return [...map.values()].sort((a, b) => (a.currency === 'CNY' ? -1 : b.currency === 'CNY' ? 1 : a.currency.localeCompare(b.currency)));
}

export function budgetOf(state: LedgerState, key: string): number {
  return state.budgets[key] ?? 0;
}

export interface MonthStats {
  expenseMinor: number;
  incomeMinor: number;
  expenseCount: number;
  incomeCount: number;
  count: number;
  aaCount: number;
  foreignAA: CurrencySum[];
  perCategory: CategorySlice[];
  daysInMonth: number;
  daysElapsed: number;
  daysRemaining: number;
  dailyAvgMinor: number;
  budgetMinor: number;
  remainingMinor: number;
  usedRatio: number;
  dailyAllowanceMinor: number;
}

export function monthStats(state: LedgerState, key: string): MonthStats {
  const rows = personalEntriesOfMonth(state, key);
  const perCategory = new Map<ExpenseCategory, CategorySlice>();
  const foreign = new Map<string, CurrencySum>();
  let expenseMinor = 0;
  let incomeMinor = 0;
  let expenseCount = 0;
  let incomeCount = 0;
  let aaCount = 0;

  for (const entry of rows) {
    if (entry.aa) aaCount += 1;
    if (entry.currency !== 'CNY') {
      const sum = foreign.get(entry.currency) ?? { currency: entry.currency, expenseMinor: 0, incomeMinor: 0, count: 0 };
      if (entry.kind === 'income') sum.incomeMinor += entry.minor;
      else sum.expenseMinor += entry.minor;
      sum.count += 1;
      foreign.set(entry.currency, sum);
      continue;
    }
    if (entry.kind === 'income') {
      incomeMinor += entry.minor;
      incomeCount += 1;
      continue;
    }
    expenseMinor += entry.minor;
    expenseCount += 1;
    const slice = perCategory.get(entry.category) ?? { category: entry.category, minor: 0, count: 0 };
    slice.minor += entry.minor;
    slice.count += 1;
    perCategory.set(entry.category, slice);
  }

  const [y, m] = key.split('-').map(Number);
  const daysInMonth = new Date(y, m, 0).getDate();
  const todayKey = currentMonthKey();
  let daysElapsed: number;
  let daysRemaining: number;
  if (key === todayKey) {
    daysElapsed = new Date().getDate();
    daysRemaining = daysInMonth - daysElapsed;
  } else if (key < todayKey) {
    daysElapsed = daysInMonth;
    daysRemaining = 0;
  } else {
    daysElapsed = 0;
    daysRemaining = daysInMonth;
  }

  const budgetMinor = budgetOf(state, key);
  const remainingMinor = budgetMinor - expenseMinor;
  const usedRatio = budgetMinor > 0 ? expenseMinor / budgetMinor : 0;
  const dailyAvgMinor = daysElapsed > 0 ? Math.round(expenseMinor / daysElapsed) : 0;
  const dailyAllowanceMinor =
    budgetMinor > 0 && daysRemaining > 0 ? Math.round(Math.max(0, remainingMinor) / daysRemaining) : 0;

  return {
    expenseMinor,
    incomeMinor,
    expenseCount,
    incomeCount,
    count: rows.length,
    aaCount,
    foreignAA: [...foreign.values()].sort((a, b) => a.currency.localeCompare(b.currency)),
    perCategory: [...perCategory.values()].sort((a, b) => b.minor - a.minor),
    daysInMonth,
    daysElapsed,
    daysRemaining,
    dailyAvgMinor,
    budgetMinor,
    remainingMinor,
    usedRatio,
    dailyAllowanceMinor,
  };
}

export interface DayGroup {
  dayKey: string;
  label: string;
  weekday: string;
  items: PersonalEntry[];
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function groupByDay(rows: PersonalEntry[]): DayGroup[] {
  const groups = new Map<string, DayGroup>();
  for (const entry of rows) {
    const d = new Date(entry.occurredAt);
    const dayKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    let group = groups.get(dayKey);
    if (!group) {
      group = {
        dayKey,
        label: `${d.getMonth() + 1}月${d.getDate()}日`,
        weekday: WEEKDAYS[d.getDay()],
        items: [],
      };
      groups.set(dayKey, group);
    }
    group.items.push(entry);
  }
  return [...groups.values()].sort((a, b) => (a.dayKey < b.dayKey ? 1 : -1));
}
