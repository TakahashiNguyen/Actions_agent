import { describe, expect, it, vi } from 'vitest';

import type { BackoffScheduler } from '../../src/scripts/retry/BackoffScheduler';
import { RetryExecutor } from '../../src/scripts/retry/RetryExecutor';

const zeroScheduler: BackoffScheduler = { compute: () => 0 };

describe('RetryExecutor', () => {
  it('thành công ngay lần thử đầu', async () => {
    const cmd = vi.fn().mockResolvedValue(0);
    const executor = new RetryExecutor(
      { maxAttempts: 3, baseSeconds: 1 },
      zeroScheduler,
    );
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(true);
    expect(result.attempts).toBe(1);
    expect(result.lastExitCode).toBe(0);
    expect(cmd).toHaveBeenCalledTimes(1);
  });

  it('thất bại rồi thành công lần thứ 2', async () => {
    const cmd = vi.fn().mockResolvedValueOnce(1).mockResolvedValue(0);
    const executor = new RetryExecutor(
      { maxAttempts: 3, baseSeconds: 1 },
      zeroScheduler,
    );
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(true);
    expect(result.attempts).toBe(2);
    expect(cmd).toHaveBeenCalledTimes(2);
  });

  it('maxAttempts=1, cmd thất bại → fail ngay, attempts=1', async () => {
    const cmd = vi.fn().mockResolvedValue(1);
    const executor = new RetryExecutor(
      { maxAttempts: 1, baseSeconds: 1 },
      zeroScheduler,
    );
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(false);
    expect(result.attempts).toBe(1);
    expect(result.lastExitCode).toBe(1);
    expect(cmd).toHaveBeenCalledTimes(1);
  });

  it('thất bại hết số lần thử => fail', async () => {
    const cmd = vi.fn().mockResolvedValue(1);
    const executor = new RetryExecutor(
      { maxAttempts: 2, baseSeconds: 1 },
      zeroScheduler,
    );
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(false);
    expect(result.attempts).toBe(2);
    expect(result.lastExitCode).toBe(1);
    expect(cmd).toHaveBeenCalledTimes(2);
  });

  it('ném khi options không hợp lệ', () => {
    expect(
      () => new RetryExecutor({ maxAttempts: 0, baseSeconds: 1 }),
    ).toThrow();
    expect(
      () => new RetryExecutor({ maxAttempts: 3, baseSeconds: -1 }),
    ).toThrow();
  });

  it('sử dụng default BackoffScheduler khi không truyền scheduler', async () => {
    const cmd = vi.fn().mockResolvedValueOnce(1).mockResolvedValue(0);
    const executor = new RetryExecutor({
      maxAttempts: 2,
      baseSeconds: 0,
    });
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(true);
    expect(result.attempts).toBe(2);
  });
});
