// 本地路由验收：直接调用真实 application 处理器 + 内存数据库。
import assert from 'node:assert/strict';
import { application } from '../functions/routes.mjs';
import { createMemoryDb } from './cloud-local.mjs';

const runtime = createMemoryDb();
const handle = application(runtime);

// 模拟部署入口 errorResponse：把 BackendError 转成安全 JSON 响应
const serve = async (request) => {
  try { return await handle({ request }); }
  catch (error) { return Response.json({ error: error.code ?? 'internal' }, { status: error.status ?? 500 }); }
};

const call = (method, path, body) => serve(new Request(`http://127.0.0.1/functions/v1/app${path}`, {
  method,
  headers: body === undefined ? {} : { 'content-type': 'application/json' },
  body: body === undefined ? undefined : JSON.stringify(body),
}));

const slice = (rev, senderId, note, extra = {}) => ({
  group: { id: 'grp_1', name: '周末火锅', baseCurrency: 'CNY', memberIds: ['ppl_a', 'ppl_b'], createdAt: 1 },
  people: [{ id: 'ppl_a', name: '我' }, { id: 'ppl_b', name: '朋友' }],
  expenses: [{ id: 'exp_1', groupId: 'grp_1', payerId: 'ppl_a', amountMinor: 12000, note, category: 'meal', occurredAt: 1, paidCurrency: 'CNY', fxRate: 1, tipMinor: 0, feeMinor: 0, participantIds: ['ppl_a', 'ppl_b'], proxyForId: null }],
  rev,
  updatedAt: 1000 + rev,
  senderId,
  ...extra,
});

const bill = (id, payerId, note, extra = {}) => ({
  id, groupId: 'grp_1', payerId, amountMinor: 12000, note, category: 'meal', occurredAt: 1,
  paidCurrency: 'CNY', fxRate: 1, tipMinor: 0, feeMinor: 0, participantIds: ['ppl_a', 'ppl_b'], proxyForId: null, ...extra,
});

// health
let res = await call('GET', '/api/health');
assert.equal(res.status, 200);
assert.deepEqual(await res.json(), { ok: true });

// 创建房间
res = await call('POST', '/api/rooms', { state: slice(1, 'device-a', '锅底') });
assert.equal(res.status, 201);
const created = await res.json();
assert.match(created.code, /^[A-HJ-NP-Z2-9]{8}$/);
assert.equal(created.rev, 1);
const code = created.code;

// 读取
res = await call('GET', `/api/rooms/${code}`);
assert.equal(res.status, 200);
const read = await res.json();
assert.equal(read.state.expenses[0].note, '锅底');
assert.deepEqual(read.members, {});

// 更高 rev 被接受
res = await call('POST', `/api/rooms/${code}/state`, { state: slice(2, 'device-b', '加了一份毛肚') });
assert.equal(res.status, 200);
let body = await res.json();
assert.equal(body.accepted, true);
assert.equal(body.rev, 2);

// 更低 rev 被拒绝，返回当前状态
res = await call('POST', `/api/rooms/${code}/state`, { state: slice(1, 'device-a', '过期写入') });
body = await res.json();
assert.equal(body.accepted, false);
assert.equal(body.rev, 2);
assert.equal(body.state.expenses[0].note, '加了一份毛肚');

// 相同 rev 比 updatedAt，再比 senderId
res = await call('POST', `/api/rooms/${code}/state`, { state: { ...slice(2, 'device-z', '同rev更晚'), updatedAt: 9999 } });
body = await res.json();
assert.equal(body.accepted, true);
assert.equal(body.senderId, 'device-z');

// 并发记账：两台设备都基于 rev 2 各记一笔，后到的写入不能吞掉先到的
res = await call('POST', `/api/rooms/${code}/state`, {
  state: { ...slice(3, 'device-a', 'A 的账单'), updatedAt: 10000, expenses: [bill('exp_a', 'ppl_a', 'A 的账单', { editedAt: 1 })] },
});
assert.equal((await res.json()).accepted, true);
res = await call('POST', `/api/rooms/${code}/state`, {
  state: { ...slice(3, 'device-b', 'B 的账单'), updatedAt: 10001, expenses: [bill('exp_b', 'ppl_b', 'B 的账单', { editedAt: 2 })] },
});
body = await res.json();
assert.equal(body.accepted, true);
const afterConcurrent = body.state.expenses.map((e) => e.id);
assert.ok(afterConcurrent.includes('exp_a'));
assert.ok(afterConcurrent.includes('exp_b'));

// 同一笔账单两端改：editedAt 较新的胜出
res = await call('POST', `/api/rooms/${code}/state`, {
  state: { ...slice(4, 'device-a', '旧修改'), updatedAt: 10002, expenses: [bill('exp_a', 'ppl_a', '旧修改', { editedAt: 1 })] },
});
body = await res.json();
assert.equal(body.state.expenses.find((e) => e.id === 'exp_a').note, '旧修改');
res = await call('POST', `/api/rooms/${code}/state`, {
  state: { ...slice(4, 'device-b', '新修改'), updatedAt: 10003, expenses: [bill('exp_a', 'ppl_b', '新修改', { editedAt: 9 })] },
});
body = await res.json();
assert.equal(body.state.expenses.find((e) => e.id === 'exp_a').note, '新修改');
assert.equal(body.state.expenses.find((e) => e.id === 'exp_a').payerId, 'ppl_b');

// 删除墓碑：已删账单不会被另一端旧快照复活
res = await call('POST', `/api/rooms/${code}/state`, {
  state: { ...slice(5, 'device-a', '移除 A'), updatedAt: 10004, expenses: [], removed: { exp_a: { at: 50, groupId: 'grp_1', kind: 'delete' } } },
});
assert.equal((await res.json()).accepted, true);
res = await call('POST', `/api/rooms/${code}/state`, {
  state: { ...slice(5, 'device-b', 'B 又带上 A'), updatedAt: 10005, expenses: [bill('exp_a', 'ppl_a', 'B 又带上 A', { editedAt: 2 })] },
});
body = await res.json();
assert.equal(body.state.expenses.some((e) => e.id === 'exp_a'), false);
assert.equal(body.state.removed.exp_a.kind, 'delete');

// 移出群组的墓碑：只把它从房间里拿掉，不会被判成整条删除
res = await call('POST', `/api/rooms/${code}/state`, {
  state: { ...slice(6, 'device-a', '移除 B'), updatedAt: 10006, expenses: [], removed: { exp_b: { at: 60, groupId: 'grp_1', kind: 'detach' } } },
});
body = await res.json();
assert.equal(body.state.expenses.some((e) => e.id === 'exp_b'), false);
assert.equal(body.state.removed.exp_b.kind, 'detach');

// 删除后又被编辑（editedAt 晚于墓碑）：按恢复处理
res = await call('POST', `/api/rooms/${code}/state`, {
  state: { ...slice(7, 'device-b', '恢复 A'), updatedAt: 10007, expenses: [bill('exp_a', 'ppl_a', '恢复 A', { editedAt: 100 })], removed: { exp_a: { at: 50, groupId: 'grp_1', kind: 'delete' } } },
});
body = await res.json();
assert.equal(body.state.expenses.find((e) => e.id === 'exp_a').note, '恢复 A');

// presence 心跳与过期清理
res = await call('POST', `/api/rooms/${code}/presence`, { id: 'device-a', name: '小A' });
assert.equal(res.status, 200);
body = await res.json();
assert.equal(body.members['device-a'].name, '小A');
runtime.tables.aa_rooms[0].members['device-old'] = { name: '过期者', ts: Date.now() - 60000 };
res = await call('POST', `/api/rooms/${code}/presence`, { id: 'device-b', name: '小B' });
body = await res.json();
assert.equal(body.members['device-old'], undefined);
assert.equal(Object.keys(body.members).length, 2);

// 未知房间 404
res = await call('GET', '/api/rooms/AAAAAAAA');
assert.equal(res.status, 404);
assert.equal((await res.json()).error, 'room_not_found');

// 非法输入
res = await call('POST', '/api/rooms', { state: { rev: -1 } });
assert.equal(res.status, 400);
res = await call('POST', `/api/rooms/${code}/presence`, { id: 'x', name: '' });
assert.equal(res.status, 400);

// 方法拒绝
res = await call('DELETE', `/api/rooms/${code}`);
assert.equal(res.status, 405);

// 超大载荷
res = await serve(new Request(`http://127.0.0.1/functions/v1/app/api/rooms/${code}/state`, {
  method: 'POST',
  headers: { 'content-type': 'application/json' },
  body: JSON.stringify({ state: slice(3, 'device-a', 'x'.repeat(300000)) }),
}));
assert.equal(res.status, 413);

// 未知路径
res = await call('GET', '/api/nope');
assert.equal(res.status, 404);

/* ---------- 两台设备并发记账回归（旧 bug：先到的会被后到的整片覆盖） ---------- */

res = await call('POST', '/api/rooms', { state: slice(1, 'device-a', '营地费') });
const room2 = await res.json();
const code2 = room2.code;
const base = await (await call('GET', `/api/rooms/${code2}`)).json();
const baseRev = base.rev;

// A、B 都基于同一基线各记一笔，用同 rev 并发提交
await call('POST', `/api/rooms/${code2}/state`, {
  state: { ...slice(baseRev + 1, 'device-a', 'A 的木炭'), updatedAt: 2000, expenses: [bill('exp_a', 'ppl_a', 'A 的木炭', { editedAt: 11 }), ...base.state.expenses] },
});
await call('POST', `/api/rooms/${code2}/state`, {
  state: { ...slice(baseRev + 1, 'device-b', 'B 的烤炉'), updatedAt: 2001, expenses: [bill('exp_b', 'ppl_b', 'B 的烤炉', { editedAt: 12 }), ...base.state.expenses] },
});
const mergedRoom = await (await call('GET', `/api/rooms/${code2}`)).json();
const mergedIds = mergedRoom.state.expenses.map((e) => e.id).sort();
assert.ok(mergedIds.includes('exp_a') && mergedIds.includes('exp_b'), `并发记账应两笔都在，实际 ${mergedIds.join(',')}`);

// B 删除基线账单，A 同时新增：删除生效且新增保留
const delBase = {
  ...slice(mergedRoom.rev + 1, 'device-b', '删营地费'),
  updatedAt: 3000,
  expenses: mergedRoom.state.expenses.filter((e) => e.id !== 'exp_1'),
  removed: { exp_1: { at: 3000, groupId: 'grp_1', kind: 'delete' } },
};
const addBase = {
  ...slice(mergedRoom.rev + 1, 'device-a', 'A 的饮料'),
  updatedAt: 3001,
  expenses: [bill('exp_c', 'ppl_a', 'A 的饮料', { editedAt: 13 }), ...mergedRoom.state.expenses],
};
await call('POST', `/api/rooms/${code2}/state`, { state: delBase });
await call('POST', `/api/rooms/${code2}/state`, { state: addBase });
const afterRoom = await (await call('GET', `/api/rooms/${code2}`)).json();
const afterIds2 = afterRoom.state.expenses.map((e) => e.id).sort();
assert.deepEqual(afterIds2, ['exp_a', 'exp_b', 'exp_c'], `删除与新增应同时成立，实际 ${afterIds2.join(',')}`);

console.log('cloud routes: all assertions passed');