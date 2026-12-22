import { describe, expect, it, vi } from 'vitest';

import { BackoffScheduler } from '../../src/scripts/retry/BackoffScheduler';
import { RetryFacade } from '../../src/scripts/retry/RetryFacade';

describe('RetryFacade', () => {
  it('execute delegate đến RetryExecutor', async () => {
    const facade = new RetryFacade({ maxAttempts: 2, baseSeconds: 1 });
    const cmd = vi.fn().mockResolvedValue(0);
    const result = await facade.execute(cmd);
    expect(result.isSuccess()).toBe(true);
    expect(result.attempts).toBe(1);
  });

  it('executeHttp delegate đến HttpRetryExecutor', async () => {
    const facade = new RetryFacade({ maxAttempts: 2, baseSeconds: 1 });
    const cmd = vi.fn().mockResolvedValue('201');
    const result = await facade.executeHttp(cmd);
    expect(result.isSuccess()).toBe(true);
    expect(result.lastHttpCode).toBe('201');
  });

  it('getScheduler trả về BackoffScheduler', () => {
    const facade = new RetryFacade({ maxAttempts: 2, baseSeconds: 1 });
    expect(facade.getScheduler()).toBeInstanceOf(BackoffScheduler);
  });

  it('sleepSeconds ngủ rồi trả về số giây', async () => {
    const facade = new RetryFacade({ maxAttempts: 2, baseSeconds: 1 });
    const seconds = await facade.sleepSeconds(1, 2);
    expect(seconds).toBeGreaterThanOrEqual(1);
    expect(seconds).toBeLessThanOrEqual(3);
  });

  it('ném khi options không hợp lệ', () => {
    expect(() => new RetryFacade({ maxAttempts: 0, baseSeconds: 1 })).toThrow();
    expect(
      () => new RetryFacade({ maxAttempts: 3, baseSeconds: -1 }),
    ).toThrow();
  });
});
