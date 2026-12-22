import { describe, expect, it } from 'vitest';

import { BackoffScheduler } from '../../src/scripts/retry/BackoffScheduler';

describe('BackoffScheduler', () => {
  it('mặc định maxSleepSeconds là 30', () => {
    const scheduler = new BackoffScheduler();
    expect(scheduler.compute(100, 10)).toBe(30);
  });

  it('tùy chỉnh maxSleepSeconds qua props', () => {
    const scheduler = new BackoffScheduler({ maxSleepSeconds: 5 });
    expect(scheduler.compute(100, 10)).toBe(5);
  });

  it('attempt=1 => backoff 0 + jitter [0,2]', () => {
    const scheduler = new BackoffScheduler({ maxSleepSeconds: 30 });
    const t = scheduler.compute(1, 1);
    expect(t).toBeGreaterThanOrEqual(0);
    expect(t).toBeLessThanOrEqual(2);
  });

  it('attempt=2 => backoff base + jitter [0,2]', () => {
    const scheduler = new BackoffScheduler({ maxSleepSeconds: 30 });
    const t = scheduler.compute(1, 2);
    expect(t).toBeGreaterThanOrEqual(1);
    expect(t).toBeLessThanOrEqual(3);
  });

  it('attempt=3 => backoff base*2 + jitter [0,2]', () => {
    const scheduler = new BackoffScheduler({ maxSleepSeconds: 30 });
    const t = scheduler.compute(1, 3);
    expect(t).toBeGreaterThanOrEqual(2);
    expect(t).toBeLessThanOrEqual(4);
  });

  it('attempt=5 (base=1) => backoff 8 + jitter [0,2]', () => {
    const scheduler = new BackoffScheduler({ maxSleepSeconds: 30 });
    const t = scheduler.compute(1, 5);
    expect(t).toBeGreaterThanOrEqual(8);
    expect(t).toBeLessThanOrEqual(10);
  });

  it('giới hạn tối đa maxSleepSeconds', () => {
    const scheduler = new BackoffScheduler({ maxSleepSeconds: 30 });
    expect(scheduler.compute(100, 10)).toBe(30);
  });

  it('ném khi baseSeconds âm', () => {
    const scheduler = new BackoffScheduler();
    expect(() => scheduler.compute(-1, 2)).toThrow();
  });

  it('ném khi attempt không phải số nguyên', () => {
    const scheduler = new BackoffScheduler();
    expect(() => scheduler.compute(1, 1.5)).toThrow();
  });
});
