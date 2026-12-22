import { describe, expect, it, vi } from 'vitest';

import type { BackoffScheduler } from '../../src/scripts/retry/BackoffScheduler';
import { HttpRetryExecutor } from '../../src/scripts/retry/HttpRetryExecutor';

const zeroScheduler: BackoffScheduler = { compute: () => 0 };

describe('HttpRetryExecutor', () => {
  it('thành công khi mã 2xx ngay lần đầu', async () => {
    const cmd = vi.fn().mockResolvedValue('200');
    const executor = new HttpRetryExecutor(
      { maxAttempts: 3, baseSeconds: 1 },
      zeroScheduler,
    );
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(true);
    expect(result.attempts).toBe(1);
    expect(result.lastHttpCode).toBe('200');
    expect(cmd).toHaveBeenCalledTimes(1);
  });

  it('thất bại retryable (429) rồi thành công 2xx', async () => {
    const cmd = vi.fn().mockResolvedValueOnce('429').mockResolvedValue('200');
    const executor = new HttpRetryExecutor(
      { maxAttempts: 3, baseSeconds: 1 },
      zeroScheduler,
    );
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(true);
    expect(result.attempts).toBe(2);
    expect(result.lastHttpCode).toBe('200');
    expect(cmd).toHaveBeenCalledTimes(2);
  });

  it('thất bại hết số lần thử với mã retryable => fail', async () => {
    const cmd = vi.fn().mockResolvedValue('500');
    const executor = new HttpRetryExecutor(
      { maxAttempts: 2, baseSeconds: 1 },
      zeroScheduler,
    );
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(false);
    expect(result.attempts).toBe(2);
    expect(result.lastHttpCode).toBe('500');
    expect(cmd).toHaveBeenCalledTimes(2);
  });

  it('mã không retryable và không phải 2xx => fail ngay, không retry', async () => {
    const cmd = vi.fn().mockResolvedValue('400');
    const executor = new HttpRetryExecutor(
      { maxAttempts: 3, baseSeconds: 1 },
      zeroScheduler,
    );
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(false);
    expect(result.attempts).toBe(1);
    expect(result.lastHttpCode).toBe('400');
    expect(cmd).toHaveBeenCalledTimes(1);
  });

  it('chuỗi không phải số => fail ngay', async () => {
    const cmd = vi.fn().mockResolvedValue('abc');
    const executor = new HttpRetryExecutor(
      { maxAttempts: 3, baseSeconds: 1 },
      zeroScheduler,
    );
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(false);
    expect(result.attempts).toBe(1);
    expect(result.lastHttpCode).toBe('abc');
    expect(cmd).toHaveBeenCalledTimes(1);
  });

  it('ném khi options không hợp lệ', () => {
    expect(
      () => new HttpRetryExecutor({ maxAttempts: 0, baseSeconds: 1 }),
    ).toThrow();
    expect(
      () => new HttpRetryExecutor({ maxAttempts: 3, baseSeconds: -1 }),
    ).toThrow();
  });

  it('maxAttempts=1, mã retryable → fail ngay sau 1 lần, không retry', async () => {
    const cmd = vi.fn().mockResolvedValue('500');
    const executor = new HttpRetryExecutor(
      { maxAttempts: 1, baseSeconds: 1 },
      zeroScheduler,
    );
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(false);
    expect(result.attempts).toBe(1);
    expect(result.lastHttpCode).toBe('500');
    expect(cmd).toHaveBeenCalledTimes(1);
  });

  it('mã 3xx không retryable và không 2xx => fail ngay', async () => {
    const cmd = vi.fn().mockResolvedValue('301');
    const executor = new HttpRetryExecutor(
      { maxAttempts: 3, baseSeconds: 1 },
      zeroScheduler,
    );
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(false);
    expect(result.attempts).toBe(1);
    expect(result.lastHttpCode).toBe('301');
    expect(cmd).toHaveBeenCalledTimes(1);
  });

  it('mã 5xx retryable hết số lần thử => fail, attempts=maxAttempts', async () => {
    const cmd = vi.fn().mockResolvedValue('503');
    const executor = new HttpRetryExecutor(
      { maxAttempts: 2, baseSeconds: 1 },
      zeroScheduler,
    );
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(false);
    expect(result.attempts).toBe(2);
    expect(result.lastHttpCode).toBe('503');
    expect(cmd).toHaveBeenCalledTimes(2);
  });

  it('mã 2xx thử thứ 2 sau 429 lần đầu', async () => {
    const cmd = vi.fn().mockResolvedValueOnce('429').mockResolvedValue('201');
    const executor = new HttpRetryExecutor(
      { maxAttempts: 3, baseSeconds: 1 },
      zeroScheduler,
    );
    const result = await executor.execute(cmd);
    expect(result.isSuccess()).toBe(true);
    expect(result.attempts).toBe(2);
    expect(result.lastHttpCode).toBe('201');
    expect(cmd).toHaveBeenCalledTimes(2);
  });
});
