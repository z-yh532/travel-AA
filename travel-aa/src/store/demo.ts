import { createGroup } from '../domain/group';
import type { Expense, ExpenseCategory, LedgerState, Person, SplitMode, TxnKind } from '../domain/types';
import { DEFAULT_PREFS } from '../domain/types';
import { myPersonId } from './device';

/* ---------- 日常记账示例（默认载入，落在当前月份） ---------- */

let dayCounter = 0;

function dailyTxn(meId: string, kind: TxnKind, day: number, category: ExpenseCategory, note: string, minor: number, hour = 12): Expense {
  dayCounter += 1;
  const now = new Date();
  return {
    id: `demo_day_${dayCounter}`,
    kind,
    groupId: null,
    payerId: meId,
    amountMinor: minor,
    paidCurrency: 'CNY',
    fxRate: 1,
    tipMinor: 0,
    feeMinor: 0,
    participantIds: [meId],
    proxyForId: null,
    category,
    note,
    occurredAt: new Date(now.getFullYear(), now.getMonth(), day, hour).getTime(),
  };
}

export function buildDemoState(): LedgerState {
  dayCounter = 0;
  // 「我」用本机唯一 id：所有设备共用 demo_me 会让加入群组时把别人当成自己而互相挤掉
  const me: Person = { id: myPersonId(), name: '我', hue: 0 };
  const now = new Date();
  const monthKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  const expenses: Expense[] = [
    dailyTxn(me.id, 'income', 1, 'living', '家里打来的生活费', 150_000, 9),
    dailyTxn(me.id, 'expense', 1, 'food', '食堂二楼黄焖鸡', 3_800, 12),
    dailyTxn(me.id, 'expense', 2, 'food', '早餐豆浆包子', 1_200, 8),
    dailyTxn(me.id, 'expense', 2, 'transport', '公交卡充值', 4_000, 9),
    dailyTxn(me.id, 'expense', 3, 'study', '专业课教材', 15_600, 14),
    dailyTxn(me.id, 'expense', 4, 'fun', '和室友奶茶', 4_500, 16),
    dailyTxn(me.id, 'expense', 5, 'other', '洗衣液和纸巾', 8_900, 19),
    dailyTxn(me.id, 'expense', 6, 'food', '外卖凑满减', 6_200, 12),
    dailyTxn(me.id, 'expense', 7, 'shopping', '换季T恤', 21_000, 15),
    dailyTxn(me.id, 'expense', 8, 'transport', '地铁去博物馆', 3_000, 10),
    dailyTxn(me.id, 'expense', 9, 'study', '打印课件资料', 5_500, 11),
    dailyTxn(me.id, 'expense', 10, 'fun', '电影票', 7_600, 20),
  ];

  return {
    version: 2,
    rev: 0,
    updatedAt: 0,
    people: [me],
    groups: [],
    expenses,
    currentPersonId: me.id,
    prefs: { ...DEFAULT_PREFS },
    savedViews: [],
    budgets: { [monthKey]: 200_000 },
    removed: {},
  };
}

/* ---------- 旅行 AA 示例（第二阶段场景预设） ---------- */

export const DEMO_PEOPLE: Person[] = [
  { id: 'demo_a', name: '阿哲', hue: 0 },
  { id: 'demo_b', name: '小美', hue: 1 },
  { id: 'demo_c', name: 'Lin', hue: 2 },
  { id: 'demo_d', name: '老K', hue: 3 },
];

const ALL = DEMO_PEOPLE.map((person) => person.id);
const DAY = 86_400_000;
const START = Date.UTC(2026, 10, 20, 1, 0, 0);

interface BillInput {
  day: number;
  hour?: number;
  payer: string;
  category: ExpenseCategory;
  note: string;
  minor: number;
  currency?: string;
  rate?: number;
  tip?: number;
  fee?: number;
  participants?: string[];
  mode?: SplitMode;
  shares?: Record<string, number>;
  proxy?: string;
  personal?: boolean;
}

let counter = 0;

function bill(input: BillInput): Expense {
  counter += 1;
  return {
    id: `demo_exp_${counter}`,
    kind: 'expense',
    groupId: input.personal ? null : 'demo_group',
    payerId: input.payer,
    amountMinor: input.minor,
    paidCurrency: input.currency ?? 'CNY',
    fxRate: input.rate ?? 1,
    tipMinor: input.tip ?? 0,
    feeMinor: input.fee ?? 0,
    participantIds: input.participants ?? ALL,
    proxyForId: input.proxy ?? null,
    category: input.category,
    note: input.note,
    occurredAt: START + (input.day - 1) * DAY + (input.hour ?? 9) * 3_600_000,
    splitMode: input.mode ?? 'equal',
    sharesInput: input.shares,
  };
}

export function buildTravelDemoState(): LedgerState {
  counter = 0;
  const group = createGroup({
    name: '关西 5 日',
    members: DEMO_PEOPLE,
    baseCurrency: 'CNY',
  });

  const expenses: Expense[] = [
    bill({ day: 1, hour: 7, payer: 'demo_a', category: 'transport', note: '上海→关西 机票 4 张', minor: 512_000, fee: 6_000 }),
    bill({ day: 1, hour: 12, payer: 'demo_b', category: 'transport', note: '关空特急 HARUKA', minor: 4_800, currency: 'JPY', rate: 0.048 }),
    bill({ day: 1, hour: 16, payer: 'demo_a', category: 'other', note: '民宿两晚 · 老K 单住加价', minor: 480_000, mode: 'weight', shares: { demo_a: 1, demo_b: 1, demo_c: 1, demo_d: 1.4 } }),
    bill({ day: 1, hour: 20, payer: 'demo_c', category: 'food', note: '居酒屋迎新局（老K 没来）', minor: 18_000, currency: 'JPY', rate: 0.048, tip: 2_000, participants: ['demo_a', 'demo_b', 'demo_c'] }),
    bill({ day: 2, hour: 9, payer: 'demo_c', category: 'fun', note: '环球影城门票', minor: 15_000, currency: 'JPY', rate: 0.048 }),
    bill({ day: 2, hour: 13, payer: 'demo_d', category: 'food', note: '园区午餐', minor: 6_400, currency: 'JPY', rate: 0.048 }),
    bill({ day: 2, hour: 18, payer: 'demo_b', category: 'transport', note: '地铁一日券 ×4', minor: 3_200, currency: 'JPY', rate: 0.048 }),
    bill({ day: 2, hour: 22, payer: 'demo_a', category: 'other', note: '便利店宵夜', minor: 2_350, currency: 'JPY', rate: 0.048, participants: ['demo_a', 'demo_b'] }),
    bill({ day: 3, hour: 10, payer: 'demo_b', category: 'other', note: '民宿第三晚', minor: 240_000 }),
    bill({ day: 3, hour: 19, payer: 'demo_a', category: 'food', note: '烧肉放题 · 按实际吃的算', minor: 22_000, currency: 'JPY', rate: 0.048, tip: 3_000, mode: 'custom', shares: { demo_a: 40_000, demo_b: 30_000, demo_c: 25_000, demo_d: 25_000 } }),
    bill({ day: 3, hour: 14, payer: 'demo_d', category: 'fun', note: '奈良公园联票', minor: 2_400, currency: 'JPY', rate: 0.048 }),
    bill({ day: 3, hour: 16, payer: 'demo_a', category: 'fun', note: '阿哲为老K垫付的和服体验', minor: 36_000, proxy: 'demo_d', participants: ['demo_d'] }),
    bill({ day: 4, hour: 8, payer: 'demo_b', category: 'transport', note: '返程机票 4 张', minor: 496_000, fee: 8_000 }),
    bill({ day: 4, hour: 11, payer: 'demo_c', category: 'transport', note: '机场巴士', minor: 6_000, currency: 'JPY', rate: 0.048 }),
    bill({ day: 4, hour: 13, payer: 'demo_d', category: 'food', note: '一兰拉面', minor: 5_200, currency: 'JPY', rate: 0.048, participants: ['demo_b', 'demo_d'] }),
    bill({ day: 4, hour: 17, payer: 'demo_a', category: 'other', note: '药妆代购 · 阿哲买得最多', minor: 32_000, currency: 'JPY', rate: 0.048, participants: ['demo_a', 'demo_b', 'demo_c'], mode: 'weight', shares: { demo_a: 2, demo_b: 1, demo_c: 1 } }),
    bill({ day: 5, hour: 9, payer: 'demo_b', category: 'fun', note: '大阪城天守阁', minor: 2_400, currency: 'JPY', rate: 0.048 }),
    bill({ day: 5, hour: 8, payer: 'demo_c', category: 'food', note: '便利店早餐', minor: 3_600, currency: 'JPY', rate: 0.048 }),
    bill({ day: 5, hour: 12, payer: 'demo_d', category: 'transport', note: '去机场出租车', minor: 4_800, currency: 'JPY', rate: 0.048, participants: ['demo_c', 'demo_d'] }),
    bill({ day: 5, hour: 13, payer: 'demo_a', category: 'other', note: '行李寄存', minor: 1_600, currency: 'JPY', rate: 0.048 }),
    bill({ day: 1, hour: 6, payer: 'demo_a', category: 'other', note: '签证费（个人）', minor: 35_000, participants: ['demo_a'], personal: true }),
    bill({ day: 1, hour: 6, payer: 'demo_b', category: 'other', note: '旅行保险（个人）', minor: 12_000, participants: ['demo_b'], personal: true }),
    bill({ day: 2, hour: 7, payer: 'demo_c', category: 'other', note: '转换插头（个人）', minor: 4_500, participants: ['demo_c'], personal: true }),
  ];

  return {
    version: 2,
    rev: 0,
    updatedAt: 0,
    people: DEMO_PEOPLE,
    groups: [{ ...group, id: 'demo_group' }],
    expenses,
    currentPersonId: 'demo_a',
    prefs: { ...DEFAULT_PREFS },
    savedViews: [
      {
        id: 'demo_view_fx',
        name: '只看日元账',
        filter: { query: '', category: 'all', payerId: 'all', groupId: 'demo_group', currency: 'JPY', sort: 'amount-desc' },
      },
    ],
    budgets: {},
    removed: {},
  };
}