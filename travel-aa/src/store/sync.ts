import { useSyncExternalStore } from 'react';
import { uid } from '../domain/id';
import type { LedgerState } from '../domain/types';

export interface SyncMeta {
  rev: number;
  updatedAt: number;
  senderId: string;
}

/** 决定性的 last-write-wins：修订号大者胜；相同则比时间戳；再相同则比发送者 id，保证两端收敛到同一结果 */
export function remoteWins(local: SyncMeta, incoming: SyncMeta): boolean {
  if (incoming.rev !== local.rev) return incoming.rev > local.rev;
  if (incoming.updatedAt !== local.updatedAt) return incoming.updatedAt > local.updatedAt;
  return incoming.senderId > local.senderId;
}

export interface Presence {
  id: string;
  name: string;
  ts: number;
  path: string;
}

export type SyncMessage =
  | { type: 'state'; state: LedgerState; senderId: string; replace?: boolean }
  | { type: 'presence'; presence: Presence }
  | { type: 'hello'; senderId: string };

/** 传输适配器：本地用 BroadcastChannel，云端可换成 Supabase Realtime，引擎逻辑不变 */
export interface SyncAdapter {
  publishState(state: LedgerState, senderId: string, replace?: boolean): void;
  publishPresence(presence: Presence): void;
  publishHello(senderId: string): void;
  onMessage(cb: (msg: SyncMessage) => void): () => void;
  close(): void;
}

export function createLocalAdapter(channelName: string, storageKey: string): SyncAdapter {
  const channel = typeof BroadcastChannel !== 'undefined' ? new BroadcastChannel(channelName) : null;
  let handler: ((msg: SyncMessage) => void) | null = null;

  const onStorage = (event: StorageEvent): void => {
    if (event.key !== storageKey || !event.newValue || !handler) return;
    try {
      const state = JSON.parse(event.newValue) as LedgerState;
      handler({ type: 'state', state, senderId: 'storage' });
    } catch {
      /* 忽略损坏的存储值 */
    }
  };

  return {
    publishState(state, senderId, replace) {
      channel?.postMessage({ type: 'state', state, senderId, replace } satisfies SyncMessage);
    },
    publishPresence(presence) {
      channel?.postMessage({ type: 'presence', presence } satisfies SyncMessage);
    },
    publishHello(senderId) {
      channel?.postMessage({ type: 'hello', senderId } satisfies SyncMessage);
    },
    onMessage(cb) {
      handler = cb;
      if (channel) channel.onmessage = (event: MessageEvent<SyncMessage>) => cb(event.data);
      if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
      return () => {
        handler = null;
        if (channel) channel.onmessage = null;
        if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
      };
    },
    close() {
      channel?.close();
    },
  };
}

const IDENTITY_KEY = 'travel-aa.tab.v1';
const PRESENCE_TTL = 7000;
const HEARTBEAT_MS = 2500;

function loadIdentity(): { id: string; name: string } {
  try {
    const raw = sessionStorage.getItem(IDENTITY_KEY);
    if (raw) return JSON.parse(raw) as { id: string; name: string };
  } catch {
    /* sessionStorage 不可用时落到内存身份 */
  }
  const id = uid('tab');
  const identity = { id, name: `匿名·${id.slice(-4)}` };
  try {
    sessionStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
  } catch {
    /* 忽略 */
  }
  return identity;
}

interface SyncEngineOptions {
  getState: () => LedgerState;
  applyRemote: (state: LedgerState, replace: boolean) => void;
  adapter?: SyncAdapter;
  channelName?: string;
  storageKey?: string;
}

let adapter: SyncAdapter | null = null;
let detach: (() => void) | null = null;
let heartbeat = 0;
let myId = '';
let myName = '';
let options: SyncEngineOptions | null = null;

const peers = new Map<string, Presence>();
let peersSnapshot: Presence[] = [];
const presenceListeners = new Set<() => void>();

function notifyPresence(): void {
  peersSnapshot = [...peers.values()].sort((a, b) => a.name.localeCompare(b.name));
  presenceListeners.forEach((listener) => listener());
}

function prunePeers(): void {
  const now = Date.now();
  let changed = false;
  for (const [id, presence] of peers) {
    if (now - presence.ts > PRESENCE_TTL) {
      peers.delete(id);
      changed = true;
    }
  }
  if (changed) notifyPresence();
}

function sendPresence(): void {
  if (!adapter) return;
  adapter.publishPresence({ id: myId, name: myName, ts: Date.now(), path: typeof location !== 'undefined' ? location.pathname : '/' });
}

function handleMessage(msg: SyncMessage): void {
  if (msg.type === 'state') {
    if (msg.senderId === myId || !options) return;
    // 清空/载入示例等整本替换操作直接采纳，其余按并集合并
    if (msg.replace) { options.applyRemote(msg.state, true); return; }
    const local = options.getState();
    const wins = remoteWins(
      { rev: local.rev, updatedAt: local.updatedAt, senderId: myId },
      { rev: msg.state.rev, updatedAt: msg.state.updatedAt, senderId: msg.senderId },
    );
    if (wins) options.applyRemote(msg.state, false);
    return;
  }
  if (msg.type === 'presence') {
    if (msg.presence.id === myId) return;
    peers.set(msg.presence.id, msg.presence);
    notifyPresence();
    return;
  }
  if (msg.type === 'hello') {
    if (msg.senderId !== myId) sendPresence();
  }
}

export function initSync(opts: SyncEngineOptions): void {
  if (typeof window === 'undefined') return;
  options = opts;
  const identity = loadIdentity();
  myId = identity.id;
  myName = identity.name;
  adapter = opts.adapter ?? createLocalAdapter(opts.channelName ?? 'travel-aa-sync', opts.storageKey ?? 'travel-aa.ledger.v2');
  detach = adapter.onMessage(handleMessage);
  adapter.publishHello(myId);
  sendPresence();
  heartbeat = window.setInterval(() => {
    sendPresence();
    prunePeers();
  }, HEARTBEAT_MS);
}

export function teardownSync(): void {
  if (heartbeat) window.clearInterval(heartbeat);
  heartbeat = 0;
  detach?.();
  detach = null;
  adapter?.close();
  adapter = null;
  peers.clear();
  notifyPresence();
}

export function broadcastState(state: LedgerState, replace = false): void {
  adapter?.publishState(state, myId, replace);
}

export function getMyIdentity(): { id: string; name: string } {
  return { id: myId, name: myName };
}

export function getPeers(): Presence[] {
  return peersSnapshot;
}

export function subscribePresence(listener: () => void): () => void {
  presenceListeners.add(listener);
  return () => presenceListeners.delete(listener);
}

export function usePresence(): Presence[] {
  return useSyncExternalStore(subscribePresence, getPeers, getPeers);
}