// AA 群组云同步业务路由。访问凭证 = 房间邀请码（持有即可读写该房间）。
// 依赖注入仅用于本地测试；index.ts 保留 Deno.serve 与平台注入的数据库客户端。
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
const MAX_BODY = 262144;
const PRESENCE_TTL = 20000;
const MAX_MEMBERS = 100;

function randomCode() {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return [...bytes].map((b) => CODE_ALPHABET[b % CODE_ALPHABET.length]).join('');
}

/** 与前端 remoteWins 完全一致的决胜规则 */
function incomingWins(current, incoming) {
  if (incoming.rev !== current.rev) return incoming.rev > current.rev;
  if (incoming.updatedAt !== current.updatedAt) return incoming.updatedAt > current.updatedAt;
  return incoming.senderId > current.senderId;
}

const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);

/** 墓碑按 id 取更晚者 */
function mergeRemoved(a, b) {
  const merged = { ...(isObj(a) ? a : {}) };
  for (const [id, tombstone] of Object.entries(isObj(b) ? b : {})) {
    const current = merged[id];
    if (!isObj(tombstone) || !Number.isFinite(tombstone.at)) continue;
    if (!current || tombstone.at >= current.at) {
      merged[id] = { at: tombstone.at, groupId: tombstone.groupId ?? null, kind: tombstone.kind === 'detach' ? 'detach' : 'delete' };
    }
  }
  return merged;
}

/** 某群组下仍生效的墓碑；账单编辑得比删除更晚说明已恢复 */
function tombstoneAction(removed, groupId, expense) {
  const tombstone = removed[expense.id];
  if (!tombstone || tombstone.groupId !== groupId || tombstone.at < (expense.editedAt ?? 0)) return null;
  return tombstone.kind === 'detach' ? 'detach' : 'delete';
}

/** 服务端并集合并：账单按 id 合并取 editedAt 较新者，墓碑生效，成员按 id 增补。
 *  同一版本的多台设备同时记账时，先到的不会被后到的整片覆盖。
 *  房间只存群内账单；删除/移出由墓碑（removed）表达。 */
function mergeStates(current, incoming) {
  if (!current || !isObj(current)) return incoming;
  const group = incoming.group ?? current.group;
  if (!group) return incoming;
  const removed = mergeRemoved(current.removed, incoming.removed);

  const people = new Map();
  for (const person of [...(current.people ?? []), ...(incoming.people ?? [])]) people.set(person.id, person);

  const byId = new Map();
  const stage = (expense) => {
    if (!expense || expense.groupId !== group.id) return;
    const action = tombstoneAction(removed, group.id, expense);
    if (action) { byId.delete(expense.id); return; }
    const existing = byId.get(expense.id);
    if (!existing || (expense.editedAt ?? 0) >= (existing.editedAt ?? 0)) byId.set(expense.id, expense);
  };
  for (const expense of current.expenses ?? []) stage(expense);
  for (const expense of incoming.expenses ?? []) stage(expense);

  return {
    ...incoming,
    group,
    people: [...people.values()],
    expenses: [...byId.values()],
    removed,
  };
}

export function application({ db, BackendError }) {
  const fail = (code, status) => { throw new BackendError(code, status); };
  const rows = (result) => { if (result.error) fail(result.error.code || 'database_unavailable', result.error.status || 503); return result.data; };

  async function input(request) {
    if (!request.headers.get('content-type')?.startsWith('application/json')) fail('invalid_input', 400);
    const reader = request.body?.getReader();
    if (!reader) fail('invalid_input', 400);
    let size = 0;
    const chunks = [];
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        size += value.length;
        if (size > MAX_BODY) { await reader.cancel(); fail('payload_too_large', 413); }
        chunks.push(value);
      }
    } finally { reader.releaseLock(); }
    const bytes = new Uint8Array(size);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.length; }
    try { return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
    catch { fail('invalid_input', 400); }
  }

  const str = (v, max) => typeof v === 'string' && v.length > 0 && v.length <= max;

  function validateState(state) {
    if (!state || typeof state !== 'object' || Array.isArray(state)) fail('invalid_input', 400);
    if (!Number.isSafeInteger(state.rev) || state.rev < 0 || state.rev > 2147483646) fail('invalid_input', 400);
    if (typeof state.updatedAt !== 'number' || !Number.isFinite(state.updatedAt) || state.updatedAt < 0) fail('invalid_input', 400);
    if (!str(state.senderId, 64)) fail('invalid_input', 400);
    if (state.group !== null) {
      const g = state.group;
      if (!g || typeof g !== 'object' || !str(g.id, 64) || !str(g.name, 80) || !str(g.baseCurrency, 8)
        || !Array.isArray(g.memberIds) || g.memberIds.length > 200 || !g.memberIds.every((id) => str(id, 64))
        || typeof g.createdAt !== 'number') fail('invalid_input', 400);
    }
    if (!Array.isArray(state.people) || state.people.length > 200
      || !state.people.every((p) => p && typeof p === 'object' && str(p.id, 64) && str(p.name, 80))) fail('invalid_input', 400);
    if (!Array.isArray(state.expenses) || state.expenses.length > 3000
      || !state.expenses.every((e) => e && typeof e === 'object' && str(e.id, 64)
        && typeof e.amountMinor === 'number' && Number.isFinite(e.amountMinor)
        && (e.groupId === null || str(e.groupId, 64)) && str(e.payerId, 64)
        && (e.editedAt === undefined || (typeof e.editedAt === 'number' && Number.isFinite(e.editedAt))))) fail('invalid_input', 400);
    if (state.removed !== undefined) {
      if (!isObj(state.removed) || Object.keys(state.removed).length > 3000) fail('invalid_input', 400);
      for (const [id, tombstone] of Object.entries(state.removed)) {
        if (!str(id, 64) || !isObj(tombstone) || typeof tombstone.at !== 'number' || !Number.isFinite(tombstone.at)
          || !(tombstone.groupId === null || str(tombstone.groupId, 64))) fail('invalid_input', 400);
      }
    }
  }

  async function findRoom(code) {
    const found = rows(await db.from('aa_rooms').select('code,state,rev,updated_at,sender_id,members').eq('code', code).limit(1));
    if (!found?.length) fail('room_not_found', 404);
    return found[0];
  }

  const publicRoom = (row) => ({
    state: row.state,
    rev: row.rev,
    updatedAt: Number(row.updated_at),
    senderId: row.sender_id,
    members: row.members ?? {},
  });

  return async (ctx) => {
    const request = ctx.request;
    const pathname = new URL(request.url).pathname;
    const match = pathname.match(/^\/(?:functions\/v1\/)?(?:app|app-d[0-9a-f]{32})(\/.*)?$/);
    if (!match) fail('not_found', 404);
    const path = match[1] || '/';

    if (path === '/api/health' && request.method === 'GET') return Response.json({ ok: true });

    if (path === '/api/rooms' && request.method === 'POST') {
      const body = await input(request);
      validateState(body?.state);
      const state = body.state;
      for (let attempt = 0; attempt < 5; attempt++) {
        const code = randomCode();
        const inserted = rows(await db.from('aa_rooms').insertIfAbsent({
          code, state, rev: state.rev, updated_at: state.updatedAt, sender_id: state.senderId, members: {}, created_at: new Date().toISOString(),
        }, { onConflict: 'code' }).select('code,state,rev,updated_at,sender_id,members'));
        if (inserted?.length) return Response.json({ code, ...publicRoom(inserted[0]) }, { status: 201 });
      }
      fail('room_create_failed', 503);
    }

    const room = path.match(/^\/api\/rooms\/([A-HJ-NP-Z2-9]{8})(\/state|\/presence)?$/);
    if (!room) fail('not_found', 404);
    const code = room[1];
    const sub = room[2];

    if (!sub && request.method === 'GET') {
      return Response.json(publicRoom(await findRoom(code)));
    }

    if (sub === '/state' && request.method === 'POST') {
      const body = await input(request);
      validateState(body?.state);
      const incoming = { rev: body.state.rev, updatedAt: body.state.updatedAt, senderId: body.state.senderId };
      // 单行 compare-and-set：以读取到的 rev 为写入条件，冲突就重读再判。
      // 判定通过后也不是整片覆盖，而是与库里的账单按 id 并集合并，保证并发记账不互相吞掉。
      for (let attempt = 0; attempt < 3; attempt++) {
        const current = await findRoom(code);
        const currentMeta = { rev: current.rev, updatedAt: Number(current.updated_at), senderId: current.sender_id };
        if (!incomingWins(currentMeta, incoming)) {
          return Response.json({ accepted: false, ...publicRoom(current) });
        }
        const state = mergeStates(current.state, body.state);
        const updated = rows(await db.from('aa_rooms')
          .update({ state, rev: incoming.rev, updated_at: incoming.updatedAt, sender_id: incoming.senderId })
          .eq('code', code).eq('rev', current.rev).eq('updated_at', current.updated_at)
          .select('code,state,rev,updated_at,sender_id,members'));
        if (updated?.length) return Response.json({ accepted: true, ...publicRoom(updated[0]) });
      }
      return Response.json({ accepted: false, ...publicRoom(await findRoom(code)) });
    }

    if (sub === '/presence' && request.method === 'POST') {
      const body = await input(request);
      if (!str(body?.id, 64) || !str(body?.name, 40)) fail('invalid_input', 400);
      const current = await findRoom(code);
      const now = Date.now();
      const members = {};
      for (const [id, entry] of Object.entries(current.members ?? {})) {
        if (entry && typeof entry.ts === 'number' && now - entry.ts <= PRESENCE_TTL && id !== body.id) members[id] = entry;
      }
      members[body.id] = { name: body.name, ts: now };
      const capped = Object.fromEntries(Object.entries(members).sort((a, b) => b[1].ts - a[1].ts).slice(0, MAX_MEMBERS));
      rows(await db.from('aa_rooms').update({ members: capped }).eq('code', code).select('code'));
      return Response.json({ members: capped });
    }

    fail('method_not_allowed', 405);
  };
}