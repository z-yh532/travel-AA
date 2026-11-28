import { uid } from '../domain/id';

/** 本机身份：每台设备一份，存 localStorage 跨会话、跨标签页保持稳定。
 *  关键点：id 必须设备唯一，绝不能像过去那样所有设备共用 demo_me，
 *  否则两台设备的人会被当成同一个，加入群组时互相挤掉。 */
const ID_KEY = 'travel-aa.cloud.identity.v1';

export interface DeviceIdentity {
  id: string;
  name: string;
}

function load(): DeviceIdentity {
  try {
    const raw = localStorage.getItem(ID_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<DeviceIdentity>;
      if (parsed && typeof parsed.id === 'string' && parsed.id) {
        return { id: parsed.id, name: typeof parsed.name === 'string' && parsed.name ? parsed.name : `匿名·${parsed.id.slice(-4)}` };
      }
    }
  } catch { /* 落到内存身份 */ }
  const id = uid('dev');
  const identity: DeviceIdentity = { id, name: `匿名·${id.slice(-4)}` };
  try { localStorage.setItem(ID_KEY, JSON.stringify(identity)); } catch { /* 忽略 */ }
  return identity;
}

let identity = load();

export function getDeviceIdentity(): DeviceIdentity {
  return identity;
}

export function setDeviceIdentity(next: DeviceIdentity): void {
  identity = next;
  try { localStorage.setItem(ID_KEY, JSON.stringify(next)); } catch { /* 忽略 */ }
}

/** 本机「我」在账本里的成员 id：由设备身份派生，天然唯一、稳定。
 *  与 cloud.ts 加入房间时使用的 `ppl_${identity.id}` 保持一致。 */
export function myPersonId(): string {
  return `ppl_${identity.id}`;
}
