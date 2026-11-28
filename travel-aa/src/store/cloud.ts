import { useSyncExternalStore } from 'react';
import type { Person } from '../domain/types';
import { getDeviceIdentity, myPersonId, setDeviceIdentity } from './device';
import { extractSlice, sliceKey, type RoomSlice, type SliceData } from './cloudSlice';
import { addGroupMember, adoptPersonalExpenses, getState, mergeCloudSlice, renamePerson, setCurrentPerson, subscribe, upsertPerson } from './ledger';
import { pushToast } from './toast';

const API = '/functions/v1/app/api';
const ROOMS_KEY = 'travel-aa.cloud.rooms.v1';
const POLL_MS = 2500;
const MEMBER_TTL = 15000;
const CODE_PATTERN = /^[A-HJ-NP-Z2-9]{8}$/;

interface RoomResponse {
  code?: string;
  accepted?: boolean;
  state: RoomSlice;
  rev: number;
  updatedAt: number;
  senderId: string;
  members: Record<string, { name: string; ts: number }>;
}

async function api<T>(path: string, body?: unknown): Promise<T> {
  const response = await fetch(`${API}${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    credentials: 'same-origin',
    headers: body === undefined ? {} : { 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!(response.headers.get('content-type') ?? '').includes('application/json')) throw new Error('service_unavailable');
  const payload = (await response.json()) as { error?: string };
  if (!response.ok) throw new Error(payload.error ?? 'request_failed');
  return payload as T;
}

function friendlyError(error: unknown): string {
  const code = error instanceof Error ? error.message : '';
  if (code === 'room_not_found') return '邀请码不存在或房间已失效';
  if (code === 'payload_too_large') return '群组数据太大，无法同步';
  return '网络不佳，正在自动重试';
}

/* ---------- 设备身份（统一由 device.ts 管理，跨标签页共享） ---------- */

export function getCloudIdentity(): { id: string; name: string } {
  return getDeviceIdentity();
}

/** 昵称未自定义时默认是「匿名·xxxx」，这类占位名不回写账本成员 */
export function isPlaceholderName(name: string): boolean {
  return name.startsWith('匿名·');
}

/** 把云端昵称写回本机身份成员，群成员、结算和账单里显示的名字才会一致 */
export function syncIdentityName(): void {
  const me = getDeviceIdentity();
  if (isPlaceholderName(me.name)) return;
  const personId = getState().currentPersonId;
  if (!personId) return;
  const person = getState().people.find((item) => item.id === personId);
  if (!person || person.name === me.name) return;
  renamePerson(personId, me.name);
}

/** 本机身份在群里的显示名：自定义昵称优先，未设置时沿用「我」 */
export function myDisplayName(): string {
  return isPlaceholderName(getDeviceIdentity().name) ? '我' : getDeviceIdentity().name;
}

export function setCloudName(name: string): void {
  const trimmed = name.trim().slice(0, 40);
  if (!trimmed) return;
  setDeviceIdentity({ ...getDeviceIdentity(), name: trimmed });
  syncIdentityName();
  notify();
}

/* ---------- 已加入房间持久化 ---------- */

interface RoomEntry {
  code: string;
  meta?: { rev: number; updatedAt: number; senderId: string };
}

function loadRooms(): Record<string, RoomEntry> {
  try {
    const raw = JSON.parse(localStorage.getItem(ROOMS_KEY) ?? '{}') as Record<string, string | RoomEntry>;
    return Object.fromEntries(
      Object.entries(raw).map(([groupId, value]) => [groupId, typeof value === 'string' ? { code: value } : value]),
    );
  } catch { return {}; }
}

function saveRoom(groupId: string, code: string): void {
  try { localStorage.setItem(ROOMS_KEY, JSON.stringify({ ...loadRooms(), [groupId]: { code } })); } catch { /* 忽略 */ }
}

function saveMeta(groupId: string, meta: RoomEntry['meta']): void {
  const entry = loadRooms()[groupId];
  if (!entry) return;
  try { localStorage.setItem(ROOMS_KEY, JSON.stringify({ ...loadRooms(), [groupId]: { ...entry, meta } })); } catch { /* 忽略 */ }
}

function dropRoom(groupId: string): void {
  const rooms = loadRooms();
  delete rooms[groupId];
  try { localStorage.setItem(ROOMS_KEY, JSON.stringify(rooms)); } catch { /* 忽略 */ }
}

/* ---------- 状态订阅 ---------- */

export interface CloudStatus {
  active: boolean;
  code: string | null;
  members: { id: string; name: string; ts: number }[];
  error: string | null;
  lastSyncAt: number;
}

const IDLE: CloudStatus = { active: false, code: null, members: [], error: null, lastSyncAt: 0 };
const statuses = new Map<string, CloudStatus>();
const listeners = new Set<() => void>();

function notify(): void {
  listeners.forEach((listener) => listener());
}

function setStatus(groupId: string, patch: Partial<CloudStatus>): void {
  statuses.set(groupId, { ...(statuses.get(groupId) ?? IDLE), ...patch });
  notify();
}

function freshMembers(members: Record<string, { name: string; ts: number }>): { id: string; name: string; ts: number }[] {
  const now = Date.now();
  return Object.entries(members)
    .filter(([, entry]) => entry && now - entry.ts <= MEMBER_TTL)
    .map(([id, entry]) => ({ id, name: entry.name, ts: entry.ts }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function useCloudStatus(groupId: string | undefined): CloudStatus {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    () => (groupId ? statuses.get(groupId) ?? IDLE : IDLE),
    () => IDLE,
  );
}

export function useCloudIdentity(): { id: string; name: string } {
  return useSyncExternalStore(
    (listener) => { listeners.add(listener); return () => listeners.delete(listener); },
    getDeviceIdentity,
    getDeviceIdentity,
  );
}

/* ---------- 会话引擎 ---------- */

interface Session {
  code: string;
  timer: number;
  unsub: () => void;
  meta: { rev: number; updatedAt: number; senderId: string };
  lastKey: string;
  busy: boolean;
  dirty: boolean;
  tick: number;
}

const sessions = new Map<string, Session>();
/** 正在建房间的群组：建群自动开云端时界面会短暂显示「开启」按钮，避免连点建出两个房间 */
const pendingRooms = new Map<string, Promise<string | null>>();

function adoptRemote(groupId: string, session: Session, response: RoomResponse): void {
  const incoming = { rev: response.rev, updatedAt: response.updatedAt, senderId: response.senderId };
  const changed = session.meta.rev !== incoming.rev
    || session.meta.updatedAt !== incoming.updatedAt
    || session.meta.senderId !== incoming.senderId;
  session.meta = incoming;
  saveMeta(groupId, incoming);
  // 本地已解散该群组就不要再合并回来，否则「解散」会被服务器旧状态反复撤销
  if (getState().groups.some((group) => group.id === groupId)) {
    if (changed && response.state?.group) mergeCloudSlice(response.state);
    session.lastKey = sliceKey(response.state);
  }
}

async function pushState(groupId: string, session: Session): Promise<void> {
  const data = extractSlice(getState(), groupId);
  if (!data.group) return;
  const key = sliceKey(data);
  if (key === session.lastKey) return;
  const state: RoomSlice = { ...data, rev: session.meta.rev + 1, updatedAt: Date.now(), senderId: getDeviceIdentity().id };
  const response = await api<RoomResponse>(`/rooms/${session.code}/state`, { state });
  adoptRemote(groupId, session, response);
}

async function poll(groupId: string, session: Session): Promise<void> {
  if (session.busy) { session.dirty = true; return; }
  // 本地已解散/删除该群组：立刻停掉会话，别再把服务器上的旧群组合并回来
  if (!getState().groups.some((group) => group.id === groupId)) {
    stopCloud(groupId);
    return;
  }
  session.busy = true;
  try {
    // 先推本地待同步变更再拉取，避免远端旧状态覆盖本地新编辑
    await pushState(groupId, session);
    const response = await api<RoomResponse>(`/rooms/${session.code}`);
    adoptRemote(groupId, session, response);
    setStatus(groupId, { members: freshMembers(response.members ?? {}), error: null, lastSyncAt: Date.now() });
    session.tick += 1;
    if (session.tick % 2 === 1) {
      const me = getDeviceIdentity();
      const presence = await api<{ members: Record<string, { name: string; ts: number }> }>(`/rooms/${session.code}/presence`, { id: me.id, name: me.name });
      setStatus(groupId, { members: freshMembers(presence.members) });
    }
  } catch (error) {
    const code = error instanceof Error ? error.message : '';
    if (code === 'room_not_found') {
      stopCloud(groupId);
      pushToast('云端房间已失效，同步已停止', { tone: 'danger' });
      return;
    }
    setStatus(groupId, { error: friendlyError(error) });
  } finally {
    session.busy = false;
    if (session.dirty) { session.dirty = false; void poll(groupId, session); }
  }
}

function startSession(groupId: string, code: string, response: RoomResponse, baseline?: SliceData): void {
  const session: Session = {
    code,
    timer: 0,
    unsub: () => {},
    meta: { rev: response.rev, updatedAt: response.updatedAt, senderId: response.senderId },
    lastKey: sliceKey(baseline ?? extractSlice(getState(), groupId)),
    busy: false,
    dirty: false,
    tick: 0,
  };
  session.unsub = subscribe(() => {
    if (sliceKey(extractSlice(getState(), groupId)) !== session.lastKey) void poll(groupId, session);
  });
  session.timer = window.setInterval(() => void poll(groupId, session), POLL_MS);
  sessions.set(groupId, session);
  saveMeta(groupId, session.meta);
  setStatus(groupId, { active: true, code, members: freshMembers(response.members ?? {}), error: null, lastSyncAt: Date.now() });
  void poll(groupId, session);
}

export function stopCloud(groupId: string): void {
  const session = sessions.get(groupId);
  if (session) {
    window.clearInterval(session.timer);
    session.unsub();
    sessions.delete(groupId);
  }
  dropRoom(groupId);
  statuses.set(groupId, IDLE);
  notify();
}

/** 为当前群组开启云端同步，返回邀请码 */
export async function enableCloud(groupId: string): Promise<string | null> {
  const existing = sessions.get(groupId);
  if (existing) return existing.code;
  const pending = pendingRooms.get(groupId);
  if (pending) return pending;
  const data = extractSlice(getState(), groupId);
  if (!data.group) return null;
  const task = (async (): Promise<string | null> => {
    // 已有房间就直接续用：避免进页面自动补开时把正在恢复的旧房间孤零零另建一个
    const saved = loadRooms()[groupId];
    if (saved) {
      try {
        const response = await api<RoomResponse>(`/rooms/${saved.code}`);
        if (response.state?.group) {
          mergeCloudSlice(response.state);
          startSession(groupId, saved.code, response, response.state);
          return saved.code;
        }
      } catch {
        /* 旧房间失效，往下新建 */
      }
    }
    const state: RoomSlice = { ...extractSlice(getState(), groupId), rev: 1, updatedAt: Date.now(), senderId: getDeviceIdentity().id };
    try {
      const response = await api<RoomResponse>('/rooms', { state });
      if (!response.code) throw new Error('request_failed');
      saveRoom(groupId, response.code);
      startSession(groupId, response.code, response);
      pushToast('云端同步已开启，把邀请链接发给朋友吧', { tone: 'success' });
      return response.code;
    } catch (error) {
      const code = error instanceof Error ? error.message : '';
      // 建群会自动开启同步，失败时要说清「账还在本机、可以重开」，别让用户以为账丢了
      pushToast(`开启失败：${code === 'payload_too_large' ? friendlyError(error) : '网络不佳，可稍后在会话页再开启'}`, { tone: 'danger' });
      return null;
    } finally {
      pendingRooms.delete(groupId);
    }
  })();
  pendingRooms.set(groupId, task);
  return task;
}

/** 用邀请码加入云端群组；成功后返回本地群组 id */
export async function joinCloud(rawCode: string, name: string): Promise<string | null> {
  const code = rawCode.trim().toUpperCase();
  if (!CODE_PATTERN.test(code)) {
    pushToast('邀请码是 8 位字母或数字，检查一下链接', { tone: 'danger' });
    return null;
  }
  setCloudName(name);
  try {
    const response = await api<RoomResponse>(`/rooms/${code}`);
    const group = response.state?.group;
    if (!group) {
      pushToast('这个房间还没有群组数据', { tone: 'danger' });
      return null;
    }
    mergeCloudSlice(response.state);
    const me = getDeviceIdentity();
    const member: Person = { id: myPersonId(), name: me.name, hue: getState().people.length % 8 };
    // 本机原来的日常账并到新身份名下，但绝不动群成员：否则会把群里同 id 的他人（如群主）一起吞掉
    const previous = getState().currentPersonId;
    upsertPerson(member);
    if (previous && previous !== member.id) adoptPersonalExpenses(previous, member.id);
    addGroupMember(group.id, member.id);
    setCurrentPerson(member.id);
    saveRoom(group.id, code);
    // 以服务器状态为基线，加入时新增的本地成员会在首轮同步推送上去
    startSession(group.id, code, response, response.state);
    pushToast(`已加入「${group.name}」`, { tone: 'success' });
    return group.id;
  } catch (error) {
    pushToast(friendlyError(error), { tone: 'danger' });
    return null;
  }
}

/** 应用启动时恢复已加入的云端房间 */
export function resumeCloud(): void {
  for (const [groupId, entry] of Object.entries(loadRooms())) {
    if (sessions.has(groupId)) continue;
    if (!getState().groups.some((group) => group.id === groupId)) {
      dropRoom(groupId);
      continue;
    }
    void api<RoomResponse>(`/rooms/${entry.code}`)
      .then((response) => {
        // 并集合并是幂等的：离线期间双方各自的账单都会保留，不会因谁更新而丢账
        if (response.state?.group) mergeCloudSlice(response.state);
        // 以服务器状态为基线：本地多出来的账单会在首轮同步补推上去
        startSession(groupId, entry.code, response, response.state);
      })
      .catch(() => dropRoom(groupId));
  }
}

// 分享出去的邀请链接必须是别人能打开的正式域名：在本地/预览（127.0.0.1、localhost 等）里
// 复制时，location.origin 是别人访问不到的内网地址，所以这里固定用线上站点域名。
const SITE_ORIGIN = 'https://daily-aa-ledger-scgojwsy5y9.qoder.zone';

export function inviteLink(code: string): string {
  return `${SITE_ORIGIN}/join/${code}`;
}

/** 按本机群组 id 取邀请链接；还没开云端（没有房间码）时返回 null */
export function groupInviteLink(groupId: string): string | null {
  const code = loadRooms()[groupId]?.code ?? sessions.get(groupId)?.code;
  return code ? inviteLink(code) : null;
}

/** 加入页预览房间里的群组名；失败时返回 null */
export async function roomGroupName(code: string): Promise<string | null> {
  if (!CODE_PATTERN.test(code)) return null;
  try {
    const response = await api<RoomResponse>(`/rooms/${code}`);
    return response.state?.group?.name ?? null;
  } catch {
    return null;
  }
}