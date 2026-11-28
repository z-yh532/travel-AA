import { useSyncExternalStore } from 'react';
import { createGroup, joinGroup } from '../domain/group';
import { uid } from '../domain/id';
import {
  DEFAULT_FILTER,
  DEFAULT_PREFS,
  normalizeCategory,
  type Expense,
  type ExpenseFilter,
  type Group,
  type LedgerState,
  type Person,
  type Prefs,
  type SavedView,
  type Tombstone,
} from '../domain/types';
import { buildDemoState, buildTravelDemoState } from './demo';
import { myPersonId } from './device';
import { mergeLedgers, mergeSlice, type SliceData } from './cloudSlice';
import { broadcastState, initSync, teardownSync } from './sync';
import { pushToast } from './toast';

const STORAGE_KEY = 'travel-aa.ledger.v2';
const LEGACY_KEY = 'travel-aa.ledger.v1';
const STATE_VERSION = 2;

function emptyState(): LedgerState {
  return {
    version: STATE_VERSION,
    rev: 0,
    updatedAt: 0,
    people: [],
    groups: [],
    expenses: [],
    currentPersonId: null,
    prefs: { ...DEFAULT_PREFS },
    savedViews: [],
    budgets: {},
    removed: {},
  };
}

function normalize(raw: Partial<LedgerState>): LedgerState {
  const base = emptyState();
  const expenses = raw.expenses ?? [];
  // 统一分类：历史账单里的机票/民宿/聚餐/门票一次性并入 6 个基础分类，幂等可重复执行
  const migrated = expenses.some((expense) => normalizeCategory(expense.category) !== expense.category)
    ? expenses.map((expense) => {
        const category = normalizeCategory(expense.category);
        return category === expense.category ? expense : { ...expense, category };
      })
    : expenses;
  return {
    ...base,
    ...raw,
    version: STATE_VERSION,
    rev: raw.rev ?? 0,
    updatedAt: raw.updatedAt ?? 0,
    prefs: { ...DEFAULT_PREFS, ...(raw.prefs ?? {}) },
    savedViews: raw.savedViews ?? [],
    people: raw.people ?? [],
    groups: raw.groups ?? [],
    expenses: migrated,
    currentPersonId: raw.currentPersonId ?? raw.people?.[0]?.id ?? null,
    budgets: raw.budgets ?? {},
    removed: raw.removed ?? {},
  };
}

function load(): LedgerState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) return normalize(migrateLegacyIdentity(JSON.parse(raw) as Partial<LedgerState>));
    const legacy = localStorage.getItem(LEGACY_KEY);
    if (legacy) return normalize(migrateLegacyIdentity(JSON.parse(legacy) as Partial<LedgerState>));
  } catch {
    /* 存储不可用时回落到内存态 */
  }
  return buildDemoState();
}

/** 旧版本所有设备的「我」都硬编码为 demo_me，多台设备会撞成同一个人。
 *  这里把尚未加入任何云端群组的老数据一次性换成本机唯一 id；已进群的交给加入流程处理。 */
function migrateLegacyIdentity(raw: Partial<LedgerState>): Partial<LedgerState> {
  if (raw.currentPersonId !== 'demo_me') return raw;
  const rooms = localStorage.getItem('travel-aa.cloud.rooms.v1');
  if (rooms && rooms !== '{}') return raw;
  const toId = myPersonId();
  const reassign = (ids: string[] | undefined) => [...new Set((ids ?? []).map((id) => (id === 'demo_me' ? toId : id)))];
  return {
    ...raw,
    people: (raw.people ?? []).map((person) => (person.id === 'demo_me' ? { ...person, id: toId } : person)),
    groups: (raw.groups ?? []).map((group) => ({ ...group, memberIds: reassign(group.memberIds) })),
    expenses: (raw.expenses ?? []).map((expense) => ({
      ...expense,
      payerId: expense.payerId === 'demo_me' ? toId : expense.payerId,
      participantIds: reassign(expense.participantIds),
      proxyForId: expense.proxyForId === 'demo_me' ? toId : expense.proxyForId,
    })),
    currentPersonId: toId,
  };
}

let state: LedgerState = load();
const listeners = new Set<() => void>();

teardownSync();
initSync({ getState: () => state, applyRemote });

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* 隐私模式或配额不足时仅保留内存状态 */
  }
}

function notify(): void {
  listeners.forEach((listener) => listener());
}

function commit(next: LedgerState, undoLabel?: string, replace = false): void {
  const previous = state;
  state = { ...next, rev: next.rev + 1, updatedAt: Date.now() };
  persist();
  notify();
  broadcastState(state, replace);
  if (undoLabel) {
    pushToast(undoLabel, {
      tone: 'info',
      actionLabel: '撤销',
      onAction: () => {
        // 撤销删除时把恢复的账单标记为「刚编辑」，这样晚于墓碑的时间会让删除墓碑失效
        const restored = new Set(
          previous.expenses.filter((item) => !state.expenses.some((expense) => expense.id === item.id)).map((item) => item.id),
        );
        state = {
          ...previous,
          expenses: previous.expenses.map((item) => (restored.has(item.id) ? touched(item) : item)),
          rev: state.rev + 1,
          updatedAt: Date.now(),
        };
        persist();
        notify();
        broadcastState(state);
        pushToast('已撤销', { tone: 'success' });
      },
    });
  }
}

function applyRemote(incoming: LedgerState, replace = false): void {
  if (replace) {
    state = normalize(incoming);
    persist();
    notify();
    pushToast('账本已在其它窗口重置', { tone: 'info' });
    return;
  }
  // 多标签同时记账时不能整本覆盖：按账单 id 并集合并，删除墓碑生效，避免丢单或复活
  const next = mergeLedgers(state, normalize(incoming));
  if (next === state) return;
  state = next;
  persist();
  notify();
  pushToast('已同步其它窗口的更新', { tone: 'info' });
}

export function getState(): LedgerState {
  return state;
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useLedger(): LedgerState {
  return useSyncExternalStore(subscribe, getState, getState);
}

export function replaceState(next: LedgerState): void {
  commit(normalize(next));
}

/* ---------- 成员 ---------- */

export function addPerson(name: string): Person {
  const person: Person = {
    id: uid('ppl'),
    name: name.trim() || '未命名',
    hue: state.people.length % 8,
  };
  commit({
    ...state,
    people: [...state.people, person],
    currentPersonId: state.currentPersonId ?? person.id,
  });
  return person;
}

export function renamePerson(id: string, name: string): void {
  commit({
    ...state,
    people: state.people.map((person) => (person.id === id ? { ...person, name: name.trim() || person.name } : person)),
  });
}

export function removePerson(id: string): boolean {
  const used =
    state.expenses.some((expense) => expense.payerId === id || expense.participantIds.includes(id) || expense.proxyForId === id) ||
    state.groups.some((group) => group.memberIds.includes(id));
  if (used) {
    pushToast('该成员还关联着账单或群组，先处理后再移除', { tone: 'danger' });
    return false;
  }
  commit(
    {
      ...state,
      people: state.people.filter((person) => person.id !== id),
      currentPersonId: state.currentPersonId === id ? (state.people.find((p) => p.id !== id)?.id ?? null) : state.currentPersonId,
    },
    '已移除成员',
  );
  return true;
}

export function setCurrentPerson(personId: string | null): void {
  commit({ ...state, currentPersonId: personId });
}

/** 按 id 增补或更新成员（云端加入时保证同一设备只有一个身份） */
export function upsertPerson(person: Person): void {
  const exists = state.people.some((item) => item.id === person.id);
  commit({
    ...state,
    people: exists ? state.people.map((item) => (item.id === person.id ? { ...item, ...person } : item)) : [...state.people, person],
    currentPersonId: state.currentPersonId ?? person.id,
  });
}

/** 加入别人的云端群组时，只把「个人日常账」迁到新身份名下，绝不改动任何群组成员。
 *  若连同群成员一起改写，会把群里同 id 的他人（例如群主）当成自己合并掉。 */
export function adoptPersonalExpenses(fromId: string, toId: string): void {
  if (fromId === toId || !fromId) return;
  const expenses = state.expenses.map((expense) =>
    expense.groupId === null && (expense.payerId === fromId || expense.participantIds.includes(fromId))
      ? {
          ...expense,
          payerId: expense.payerId === fromId ? toId : expense.payerId,
          participantIds: [...new Set(expense.participantIds.map((id) => (id === fromId ? toId : id)))],
          proxyForId: expense.proxyForId === fromId ? toId : expense.proxyForId,
        }
      : expense,
  );
  // 旧身份若仍被任何群组引用就保留，避免群成员里出现悬空 id
  const stillUsed =
    state.groups.some((group) => group.memberIds.includes(fromId)) ||
    expenses.some((expense) => expense.payerId === fromId || expense.participantIds.includes(fromId) || expense.proxyForId === fromId);
  commit({
    ...state,
    people: stillUsed ? state.people : state.people.filter((person) => person.id !== fromId),
    expenses,
    currentPersonId: state.currentPersonId === fromId ? toId : state.currentPersonId,
  });
}

/** 合并云端群组切片：只替换该群组与其账单，个人日常数据不动 */
export function mergeCloudSlice(slice: SliceData): void {
  // 旧版客户端可能仍推机票/民宿等分类，合并时一并归并到 6 个基础分类
  const normalized: SliceData = {
    ...slice,
    expenses: slice.expenses.map((expense) => {
      const category = normalizeCategory(expense.category);
      return category === expense.category ? expense : { ...expense, category };
    }),
  };
  const next = mergeSlice(state, normalized);
  if (next === state) return;
  commit(next);
}

/* ---------- 账单 ---------- */

const TOMBSTONE_LIMIT = 500;

function touched(expense: Expense): Expense {
  return { ...expense, editedAt: Date.now() };
}

function trimTombstones(removed: Record<string, Tombstone>): Record<string, Tombstone> {
  const entries = Object.entries(removed).sort((a, b) => b[1].at - a[1].at);
  return Object.fromEntries(entries.slice(0, TOMBSTONE_LIMIT));
}

/** 删除/移出群组都记墓碑：账单 id -> 时刻、当时的群组与动作，合并时据此避免复活或误删 */
function tombstonesFor(
  removed: Record<string, Tombstone>,
  ids: string[],
  groupIdOf: (id: string) => string | null,
  kind: Tombstone['kind'],
): Record<string, Tombstone> {
  const at = Date.now();
  const next = { ...removed };
  for (const id of ids) next[id] = { at, groupId: groupIdOf(id), kind };
  return trimTombstones(next);
}

const groupIdIn = (expenses: Expense[]) => (id: string) => expenses.find((item) => item.id === id)?.groupId ?? null;

function clearTombstones(removed: Record<string, Tombstone>, ids: string[]): Record<string, Tombstone> {
  const next = { ...removed };
  for (const id of ids) delete next[id];
  return next;
}

export function addExpense(input: Omit<Expense, 'id'>): Expense {
  const expense: Expense = touched({ ...input, id: uid('exp') });
  commit({ ...state, expenses: [expense, ...state.expenses] });
  pushToast('已记一笔', { tone: 'success' });
  return expense;
}

export function updateExpense(id: string, patch: Partial<Expense>): void {
  commit(
    {
      ...state,
      expenses: state.expenses.map((item) => (item.id === id ? touched({ ...item, ...patch, id }) : item)),
    },
    '账单已更新',
  );
}

export function deleteExpense(id: string): void {
  commit(
    {
      ...state,
      expenses: state.expenses.filter((item) => item.id !== id),
      removed: tombstonesFor(state.removed, [id], groupIdIn(state.expenses), 'delete'),
    },
    '已删除 1 笔账单',
  );
}

export function deleteExpenses(ids: string[]): void {
  const selected = new Set(ids);
  commit(
    {
      ...state,
      expenses: state.expenses.filter((item) => !selected.has(item.id)),
      removed: tombstonesFor(state.removed, ids, groupIdIn(state.expenses), 'delete'),
    },
    `已删除 ${ids.length} 笔账单`,
  );
}

export function duplicateExpense(id: string): void {
  const source = state.expenses.find((item) => item.id === id);
  if (!source) return;
  const copy: Expense = touched({ ...source, id: uid('exp'), occurredAt: Date.now(), note: `${source.note}（副本）` });
  commit({ ...state, expenses: [copy, ...state.expenses] });
  pushToast('已复制一笔', { tone: 'success' });
}

export function moveExpense(id: string, direction: -1 | 1): void {
  const index = state.expenses.findIndex((item) => item.id === id);
  const target = index + direction;
  if (index < 0 || target < 0 || target >= state.expenses.length) return;
  const next = [...state.expenses];
  const [item] = next.splice(index, 1);
  next.splice(target, 0, item);
  commit({ ...state, expenses: next });
}

export function reorderExpense(dragId: string, overId: string): void {
  if (dragId === overId) return;
  const from = state.expenses.findIndex((item) => item.id === dragId);
  const to = state.expenses.findIndex((item) => item.id === overId);
  if (from < 0 || to < 0) return;
  const next = [...state.expenses];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  commit({ ...state, expenses: next });
}

export function attachExpensesToGroup(expenseIds: string[], groupId: string): void {
  const selected = new Set(expenseIds);
  commit(
    {
      ...state,
      expenses: state.expenses.map((item) => (selected.has(item.id) ? touched({ ...item, groupId }) : item)),
      removed: clearTombstones(state.removed, expenseIds),
    },
    `已把 ${expenseIds.length} 笔账单加入群组`,
  );
}

export function detachExpenses(expenseIds: string[]): void {
  const selected = new Set(expenseIds);
  // 不刷新 editedAt：否则墓碑会被判成「已恢复」而不发布，别的设备就会把账单拉回群里
  commit(
    {
      ...state,
      expenses: state.expenses.map((item) => (selected.has(item.id) ? { ...item, groupId: null } : item)),
      removed: tombstonesFor(state.removed, expenseIds, groupIdIn(state.expenses), 'detach'),
    },
    `已把 ${expenseIds.length} 笔账单移出群组`,
  );
}

/* ---------- 群组 ---------- */

export function createTripGroup(name: string, memberIds: string[], baseCurrency: string): Group {
  const members = state.people.filter((person) => memberIds.includes(person.id));
  const group = createGroup({
    name,
    members,
    baseCurrency,
  });
  commit({ ...state, groups: [...state.groups, group] });
  pushToast('群组已建立，正在开启云端同步…', { tone: 'success' });
  return group;
}

export function renameGroup(id: string, name: string): void {
  commit({
    ...state,
    groups: state.groups.map((group) => (group.id === id ? { ...group, name: name.trim() || group.name } : group)),
  });
}

export function setGroupCurrency(id: string, baseCurrency: string): void {
  commit({
    ...state,
    groups: state.groups.map((group) => (group.id === id ? { ...group, baseCurrency } : group)),
  });
}

export function deleteGroup(id: string): void {
  // 解散是整本语义（群组成员/账单归属一起变），用替换广播，别让并集合并把群拉回来
  commit(
    {
      ...state,
      groups: state.groups.filter((group) => group.id !== id),
      expenses: state.expenses.map((item) => (item.groupId === id ? { ...item, groupId: null } : item)),
    },
    '群组已解散，账单保留在个人账本',
    true,
  );
}

export function addGroupMember(groupId: string, personId: string): void {
  commit({
    ...state,
    groups: state.groups.map((group) => (group.id === groupId ? joinGroup(group, personId) : group)),
  });
}

export function removeGroupMember(groupId: string, personId: string): void {
  commit(
    {
      ...state,
      groups: state.groups.map((group) =>
        group.id === groupId ? { ...group, memberIds: group.memberIds.filter((id) => id !== personId) } : group,
      ),
    },
    '已移出群组成员',
  );
}

/* ---------- 偏好与视图 ---------- */

export function setPrefs(patch: Partial<Prefs>): void {
  commit({ ...state, prefs: { ...state.prefs, ...patch } });
}

export function saveView(name: string, filter: ExpenseFilter): SavedView {
  const view: SavedView = { id: uid('view'), name: name.trim() || '未命名视图', filter: { ...filter } };
  commit({ ...state, savedViews: [...state.savedViews, view] });
  pushToast(`视图「${view.name}」已保存`, { tone: 'success' });
  return view;
}

export function deleteView(id: string): void {
  commit({ ...state, savedViews: state.savedViews.filter((view) => view.id !== id) }, '视图已删除');
}

export function resetFilter(): ExpenseFilter {
  return { ...DEFAULT_FILTER };
}

export function resetLedger(): void {
  commit(emptyState(), '账本已清空', true);
}

export function loadDemo(): void {
  commit(buildDemoState(), '示例账单已载入', true);
}

export function loadTravelDemo(): void {
  commit(buildTravelDemoState(), '旅行 AA 示例已载入', true);
}

/* ---------- 月度预算 ---------- */

export function setBudget(monthKey: string, minor: number): void {
  const budgets = { ...state.budgets };
  if (minor > 0) budgets[monthKey] = minor;
  else delete budgets[monthKey];
  commit({ ...state, budgets });
}
