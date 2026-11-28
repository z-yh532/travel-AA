import type { Expense, Group, LedgerState, Person, Tombstone } from '../domain/types';

/** 云端房间只同步一个 AA 群组的切片：群组本身 + 群内账单 + 相关成员。个人日常账单永不上传。 */
export interface RoomSlice {
  group: Group | null;
  people: Person[];
  expenses: Expense[];
  /** 删除/移出群组的墓碑：账单 id -> 墓碑。缺了它，并发合并会把已删账单复活 */
  removed?: Record<string, Tombstone>;
  rev: number;
  updatedAt: number;
  senderId: string;
}

export type SliceData = Pick<RoomSlice, 'group' | 'people' | 'expenses' | 'removed'>;

function referencedIds(slice: Pick<SliceData, 'group' | 'expenses'>): Set<string> {
  const ids = new Set(slice.group?.memberIds ?? []);
  for (const expense of slice.expenses) {
    ids.add(expense.payerId);
    expense.participantIds.forEach((id) => ids.add(id));
    if (expense.proxyForId) ids.add(expense.proxyForId);
  }
  return ids;
}

/** 墓碑是否还压着这笔账单；账单编辑得比删除更晚说明已恢复 */
function tombstoneAction(removed: Record<string, Tombstone>, groupId: string, expense: Expense): Tombstone['kind'] | null {
  const tombstone = removed[expense.id];
  if (!tombstone || tombstone.groupId !== groupId || tombstone.at < (expense.editedAt ?? 0)) return null;
  return tombstone.kind === 'detach' ? 'detach' : 'delete';
}

/** 该群组仍生效的墓碑，随切片一起发布 */
export function liveTombstones(state: Pick<LedgerState, 'removed' | 'expenses'>, groupId: string): Record<string, Tombstone> {
  const kept: Record<string, Tombstone> = {};
  for (const [id, tombstone] of Object.entries(state.removed ?? {})) {
    if (!tombstone || tombstone.groupId !== groupId) continue;
    const expense = state.expenses.find((item) => item.id === id);
    if (expense && (expense.editedAt ?? 0) >= tombstone.at) continue;
    kept[id] = tombstone;
  }
  return kept;
}

export function extractSlice(state: LedgerState, groupId: string): SliceData {
  const group = state.groups.find((item) => item.id === groupId) ?? null;
  const removed = liveTombstones(state, groupId);
  // 被墓碑压住的账单不再出现在切片里，避免「既在群里又被标删」的自相矛盾载荷
  const expenses = state.expenses.filter(
    (expense) => expense.groupId === groupId && tombstoneAction(removed, groupId, expense) === null,
  );
  const ids = referencedIds({ group, expenses });
  const people = state.people.filter((person) => ids.has(person.id));
  return { group, people, expenses, removed };
}

/** 与字段顺序、数组顺序无关的内容指纹，用于判断切片是否真的变了，避免同步回环 */
export function sliceKey(slice: SliceData): string {
  const group = slice.group
    ? [slice.group.id, slice.group.name, slice.group.baseCurrency, [...slice.group.memberIds].sort(), slice.group.createdAt]
    : null;
  const ids = referencedIds(slice);
  const people = slice.people
    .filter((person) => ids.has(person.id))
    .map((person) => [person.id, person.name, person.hue ?? null])
    .sort();
  const expenses = slice.expenses
    .map((expense) => [
      expense.id,
      expense.kind ?? 'expense',
      expense.groupId,
      expense.payerId,
      expense.amountMinor,
      expense.paidCurrency,
      expense.fxRate,
      expense.tipMinor,
      expense.feeMinor,
      [...expense.participantIds].sort(),
      expense.proxyForId,
      expense.category,
      expense.note,
      expense.occurredAt,
      expense.splitMode ?? null,
      expense.sharesInput ? Object.entries(expense.sharesInput).sort() : null,
      expense.editedAt ?? 0,
    ])
    .sort();
  const removed = Object.entries(slice.removed ?? {})
    .map(([id, tombstone]) => [id, tombstone.at, tombstone.groupId, tombstone.kind ?? 'delete'])
    .sort((a, b) => String(a[0]).localeCompare(String(b[0])));
  return JSON.stringify([group, people, expenses, removed]);
}

function mergeTombstones(a: Record<string, Tombstone> | undefined, b: Record<string, Tombstone> | undefined): Record<string, Tombstone> {
  const merged: Record<string, Tombstone> = { ...(a ?? {}) };
  for (const [id, tombstone] of Object.entries(b ?? {})) {
    const current = merged[id];
    if (!current || tombstone.at >= current.at) merged[id] = tombstone;
  }
  return merged;
}

/** 合并前后是否真有变化；把移出群组的账单也算进去，避免「转个人账」被误判成无变化。
 *  字段按固定顺序展开，避免同内容不同键序导致的假变化与推送回环。 */
function stateSignature(state: LedgerState): string {
  return JSON.stringify([
    [...state.groups]
      .map((group) => [group.id, group.name, group.baseCurrency, [...group.memberIds].sort(), group.createdAt])
      .sort(),
    [...state.people].map((person) => [person.id, person.name, person.hue ?? null]).sort(),
    [...state.expenses]
      .map((expense) => [
        expense.id, expense.groupId, expense.kind ?? 'expense', expense.payerId, expense.amountMinor,
        expense.paidCurrency, expense.fxRate, expense.tipMinor, expense.feeMinor, [...expense.participantIds].sort(),
        expense.proxyForId, expense.category, expense.note, expense.occurredAt, expense.splitMode ?? null,
        expense.sharesInput ? Object.entries(expense.sharesInput).sort() : null, expense.editedAt ?? 0,
      ])
      .sort(),
    Object.entries(state.removed ?? {})
      .map(([id, tombstone]) => [id, tombstone.at, tombstone.groupId, tombstone.kind ?? 'delete'])
      .sort(),
  ]);
}

/** 把远端切片合并进本地账本：账单按 id 并集、同一笔取 editedAt 较新者，墓碑生效；其余数据原样保留 */
export function mergeSlice(state: LedgerState, slice: SliceData): LedgerState {
  const group = slice.group;
  if (!group) return state;

  const removed = mergeTombstones(state.removed, slice.removed);
  const localById = new Map(state.expenses.map((expense) => [expense.id, expense]));
  const personalIds = new Set(state.expenses.filter((expense) => expense.groupId !== group.id).map((expense) => expense.id));

  const people = [...state.people];
  for (const person of slice.people) {
    const index = people.findIndex((item) => item.id === person.id);
    if (index >= 0) people[index] = { ...people[index], ...person };
    else people.push(person);
  }

  const groups = state.groups.some((item) => item.id === group.id)
    ? state.groups.map((item) => (item.id === group.id ? group : item))
    : [...state.groups, group];

  const byId = new Map<string, Expense>();
  const detached: Expense[] = [];
  const detach = (expense: Expense) => {
    // 移出群组：本机保留为个人账，但不重复添加
    if (personalIds.has(expense.id)) return;
    personalIds.add(expense.id);
    detached.push({ ...expense, groupId: null });
  };

  for (const expense of state.expenses) {
    if (expense.groupId !== group.id) continue;
    const action = tombstoneAction(removed, group.id, expense);
    if (action === 'delete') continue;
    if (action === 'detach') detach(expense);
    else byId.set(expense.id, expense);
  }

  for (const expense of slice.expenses) {
    if (expense.groupId !== group.id) continue;
    const localCopy = localById.get(expense.id);
    // 本机已有同一笔账单的更新版本时以本机为准，别用旧快照回滚
    if (localCopy && (localCopy.editedAt ?? 0) > (expense.editedAt ?? 0)) continue;
    const action = tombstoneAction(removed, group.id, expense);
    if (action === 'delete') {
      byId.delete(expense.id);
      continue;
    }
    if (action === 'detach') {
      byId.delete(expense.id);
      detach(expense);
      continue;
    }
    const current = byId.get(expense.id);
    if (!current || (expense.editedAt ?? 0) >= (current.editedAt ?? 0)) byId.set(expense.id, expense);
  }

  const next: LedgerState = {
    ...state,
    people,
    groups,
    expenses: [...state.expenses.filter((expense) => expense.groupId !== group.id), ...detached, ...byId.values()],
    removed,
  };

  return stateSignature(state) === stateSignature(next) ? state : next;
}

/** 整账本合并（同浏览器多标签）：账单按 id 并集、墓碑生效；成员/群组按 id 增补，界面偏好取较新一端。
 *  只做与数据安全相关的最小合并，避免两个标签页同时记账时丢单。 */
export function mergeLedgers(local: LedgerState, incoming: LedgerState): LedgerState {
  const removed = mergeTombstones(local.removed, incoming.removed);

  const people = [...local.people];
  for (const person of incoming.people) {
    const index = people.findIndex((item) => item.id === person.id);
    if (index >= 0) people[index] = { ...people[index], ...person };
    else people.push(person);
  }

  const groups = [...local.groups];
  for (const group of incoming.groups) {
    const index = groups.findIndex((item) => item.id === group.id);
    if (index < 0) groups.push(group);
    else {
      const memberIds = [...new Set([...groups[index].memberIds, ...group.memberIds])];
      groups[index] = { ...group, memberIds };
    }
  }

  const byId = new Map<string, Expense>();
  const stage = (expense: Expense) => {
    const tombstone = removed[expense.id];
    const stale = tombstone && tombstone.at >= (expense.editedAt ?? 0);
    if (stale && tombstone.groupId === expense.groupId) {
      if (tombstone.kind !== 'detach') {
        byId.delete(expense.id);
        return;
      }
      // 移出群组：仍留在个人账本，不能因为没回群里就整条丢掉
      byId.set(expense.id, expense.groupId === null ? expense : { ...expense, groupId: null });
      return;
    }
    const existing = byId.get(expense.id);
    if (!existing || (expense.editedAt ?? 0) >= (existing.editedAt ?? 0)) byId.set(expense.id, expense);
  };
  for (const expense of local.expenses) stage(expense);
  for (const expense of incoming.expenses) stage(expense);

  return {
    ...incoming,
    rev: Math.max(incoming.rev, local.rev),
    updatedAt: Math.max(incoming.updatedAt, local.updatedAt),
    people,
    groups,
    expenses: [...byId.values()],
    removed,
  };
}
