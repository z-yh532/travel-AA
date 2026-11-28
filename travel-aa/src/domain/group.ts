import { uid } from './id';
import type { CurrencyCode, Group, Person } from './types';

export function createGroup(input: {
  name: string;
  members: Person[];
  baseCurrency: CurrencyCode;
  now?: number;
}): Group {
  return {
    id: uid('grp'),
    name: input.name.trim() || '未命名旅行',
    baseCurrency: input.baseCurrency,
    memberIds: input.members.map((person) => person.id),
    createdAt: input.now ?? Date.now(),
  };
}

export function joinGroup(group: Group, personId: string): Group {
  if (group.memberIds.includes(personId)) return group;
  return { ...group, memberIds: [...group.memberIds, personId] };
}
