import { describe, expect, it } from 'vitest';
import { remoteWins, type SyncMeta } from './sync';

const meta = (rev: number, updatedAt: number, senderId: string): SyncMeta => ({ rev, updatedAt, senderId });

describe('跨窗口 last-write-wins 合并', () => {
  it('修订号大者胜', () => {
    expect(remoteWins(meta(5, 100, 'a'), meta(6, 90, 'b'))).toBe(true);
    expect(remoteWins(meta(6, 100, 'a'), meta(5, 999, 'b'))).toBe(false);
  });

  it('修订号相同比时间戳', () => {
    expect(remoteWins(meta(5, 100, 'a'), meta(5, 200, 'b'))).toBe(true);
    expect(remoteWins(meta(5, 200, 'a'), meta(5, 100, 'b'))).toBe(false);
  });

  it('修订号与时间戳都相同比发送者 id，保证两端收敛', () => {
    const a = meta(5, 100, 'tab_a');
    const b = meta(5, 100, 'tab_b');
    expect(remoteWins(a, b)).toBe(true);
    expect(remoteWins(b, a)).toBe(false);
  });

  it('完全相同的元数据不采纳（避免回播抖动）', () => {
    const a = meta(5, 100, 'tab_a');
    expect(remoteWins(a, { ...a })).toBe(false);
  });

  it('storage 兜底消息在平局时不会盖过标签页自身', () => {
    expect(remoteWins(meta(5, 100, 'tab_a'), meta(5, 100, 'storage'))).toBe(false);
  });
});