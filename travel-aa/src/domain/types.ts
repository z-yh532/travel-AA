export type CurrencyCode = string;

export type TxnKind = 'expense' | 'income';

export type ExpenseCategory =
  | 'food'
  | 'transport'
  | 'study'
  | 'shopping'
  | 'fun'
  | 'other'
  | 'flight'
  | 'stay'
  | 'meal'
  | 'ticket'
  | 'living'
  | 'salary'
  | 'parttime'
  | 'redpacket'
  | 'other_income';

export const CATEGORY_LABELS: Record<ExpenseCategory, string> = {
  food: '餐饮',
  transport: '交通',
  study: '学习',
  shopping: '购物',
  fun: '娱乐',
  other: '其他',
  flight: '机票',
  stay: '民宿',
  meal: '聚餐',
  ticket: '门票',
  living: '生活费',
  salary: '工资',
  parttime: '兼职',
  redpacket: '红包',
  other_income: '其他收入',
};

export const CATEGORY_EMOJI: Record<ExpenseCategory, string> = {
  food: '🍜',
  transport: '🚌',
  study: '📚',
  shopping: '🛍️',
  fun: '🎮',
  other: '🧺',
  flight: '✈️',
  stay: '🏠',
  meal: '🍻',
  ticket: '🎫',
  living: '💰',
  salary: '💵',
  parttime: '🧑‍💻',
  redpacket: '🧧',
  other_income: '🪙',
};

/** 统计聚合用的完整顺序：6 个基础支出分类在前，收入分类在后 */
export const CATEGORY_ORDER: ExpenseCategory[] = [
  'food',
  'transport',
  'study',
  'shopping',
  'fun',
  'other',
  'living',
  'salary',
  'parttime',
  'redpacket',
  'other_income',
];

/** 日常记账的支出分类 */
export const DAILY_CATEGORIES: ExpenseCategory[] = ['food', 'transport', 'study', 'shopping', 'fun', 'other'];

/** 收入分类 */
export const INCOME_CATEGORIES: ExpenseCategory[] = ['living', 'salary', 'parttime', 'redpacket', 'other_income'];

/** 旧版旅行分类并入 6 个基础支出分类；在加载账本时做一次幂等迁移 */
export const CATEGORY_ALIASES: Partial<Record<ExpenseCategory, ExpenseCategory>> = {
  meal: 'food',
  ticket: 'fun',
  flight: 'transport',
  stay: 'other',
};

export function normalizeCategory(category: ExpenseCategory): ExpenseCategory {
  return CATEGORY_ALIASES[category] ?? category;
}

export function kindOf(expense: { kind?: TxnKind }): TxnKind {
  return expense.kind ?? 'expense';
}

export interface Person {
  id: string;
  name: string;
  hue?: number;
}

/** 账单删除/移出群组的墓碑，云端合并时据此避免把已删账单复活 */
export interface Tombstone {
  at: number;
  groupId: string | null;
  /** delete = 彻底删除；detach = 只是移出群组，别的设备应把它留在个人账本 */
  kind: 'delete' | 'detach';
}

export interface Group {
  id: string;
  name: string;
  baseCurrency: CurrencyCode;
  memberIds: string[];
  createdAt: number;
}

export type SplitMode = 'equal' | 'weight' | 'custom';

export interface Expense {
  id: string;
  kind?: TxnKind;
  groupId: string | null;
  payerId: string;
  amountMinor: number;
  paidCurrency: CurrencyCode;
  fxRate: number;
  tipMinor: number;
  feeMinor: number;
  participantIds: string[];
  proxyForId: string | null;
  category: ExpenseCategory;
  note: string;
  occurredAt: number;
  splitMode?: SplitMode;
  sharesInput?: Record<string, number>;
  /** 最近一次修改时间；云端按 id 合并同一笔账单时用它决胜 */
  editedAt?: number;
}

export type SortKey = 'date-desc' | 'date-asc' | 'amount-desc' | 'amount-asc' | 'payer' | 'manual';

export interface ExpenseFilter {
  query: string;
  category: ExpenseCategory | 'all';
  payerId: string | 'all';
  groupId: string | 'all' | 'none';
  currency: string | 'all';
  sort: SortKey;
}

export interface SavedView {
  id: string;
  name: string;
  filter: ExpenseFilter;
}

export interface Prefs {
  theme: 'paper' | 'ink';
  rounding: 'cent' | 'unit';
  algorithm: 'greedy' | 'exact';
  chartMode: 'bar' | 'ring';
  showSettled: boolean;
}

export interface LedgerState {
  version: number;
  /** 同步修订号，每次本地变更 +1，用于跨窗口 last-write-wins 合并 */
  rev: number;
  /** 最近一次本地变更的时间戳，修订号相同时用来决胜 */
  updatedAt: number;
  people: Person[];
  groups: Group[];
  expenses: Expense[];
  currentPersonId: string | null;
  prefs: Prefs;
  savedViews: SavedView[];
  /** 月度预算，key 为 'YYYY-MM'，值为最小货币单位整数 */
  budgets: Record<string, number>;
  /** 删除/移出群组的墓碑，key 为账单 id */
  removed: Record<string, Tombstone>;
}

export const DEFAULT_FILTER: ExpenseFilter = {
  query: '',
  category: 'all',
  payerId: 'all',
  groupId: 'all',
  currency: 'all',
  sort: 'date-desc',
};

export const DEFAULT_PREFS: Prefs = {
  theme: 'paper',
  rounding: 'cent',
  algorithm: 'exact',
  chartMode: 'bar',
  showSettled: true,
};