import { describe, expect, it } from 'vitest';
import { acceptsFocusCommand } from './focusCompanion';

const command = { id: 'command', revision: 3, expiresAt: 10_000 };

describe('Mac 计时指令', () => {
  it('只允许和网页当前计时状态一致的操作', () => {
    const idle = { phase: 'idle', canStart: true } as const;
    expect(acceptsFocusCommand(idle, 3, { ...command, action: 'start' }, 9000)).toBe(true);
    expect(
      acceptsFocusCommand({ ...idle, canStart: false }, 3, { ...command, action: 'start' }, 9000),
    ).toBe(false);
    expect(acceptsFocusCommand(idle, 3, { ...command, action: 'pause' }, 9000)).toBe(false);
    const running = { phase: 'running', canStart: false } as const;
    expect(acceptsFocusCommand(running, 3, { ...command, action: 'pause' }, 9000)).toBe(true);
    expect(acceptsFocusCommand(running, 3, { ...command, action: 'resume' }, 9000)).toBe(false);
    const paused = { phase: 'paused', canStart: false } as const;
    expect(acceptsFocusCommand(paused, 3, { ...command, action: 'resume' }, 9000)).toBe(true);
  });

  it('拒绝过期指令和旧任务选择，待确认时只允许打开时间记录', () => {
    const idle = { phase: 'idle', canStart: true } as const;
    expect(acceptsFocusCommand(idle, 4, { ...command, action: 'start' }, 9000)).toBe(false);
    expect(acceptsFocusCommand(idle, 3, { ...command, action: 'start' }, 10_000)).toBe(false);
    const review = { phase: 'review', canStart: false } as const;
    expect(acceptsFocusCommand(review, 3, { ...command, action: 'resume' }, 9000)).toBe(false);
    expect(acceptsFocusCommand(review, 4, { ...command, action: 'show' }, 9000)).toBe(true);
  });
});
