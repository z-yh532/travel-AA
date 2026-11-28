import { describe, expect, it } from 'vitest';
import { createGroup, joinGroup } from './group';
import type { Person } from './types';

const people: Person[] = [
  { id: 'a', name: '阿哲' },
  { id: 'b', name: '小美' },
];

describe('群组', () => {
  it('建群后成员就是传入的人', () => {
    const group = createGroup({ name: '关西', members: [people[0]], baseCurrency: 'CNY' });
    expect(group.memberIds).toEqual(['a']);
  });

  it('同名群组也能各自独立建出来', () => {
    const a = createGroup({ name: '关西', members: [people[0]], baseCurrency: 'CNY' });
    const b = createGroup({ name: '关西', members: [people[1]], baseCurrency: 'CNY' });
    expect(a.id).not.toBe(b.id);
  });

  it('加入成员不会重复', () => {
    const group = createGroup({ name: '关西', members: [people[0]], baseCurrency: 'CNY' });
    const joined = joinGroup(group, 'b');
    expect(joined.memberIds).toEqual(['a', 'b']);
    expect(joinGroup(joined, 'b').memberIds).toHaveLength(2);
  });
});
