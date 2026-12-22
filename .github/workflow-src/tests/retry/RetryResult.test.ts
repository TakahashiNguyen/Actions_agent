import { describe, expect, it } from 'vitest';

import { RetryResult } from '../../src/scripts/retry/RetryResult';

describe('RetryResult', () => {
  it('giữ các thuộc tính từ props', () => {
    const result = new RetryResult({
      success: true,
      attempts: 3,
      lastExitCode: 0,
      lastHttpCode: null,
      message: 'ok',
    });
    expect(result.isSuccess()).toBe(true);
    expect(result.attempts).toBe(3);
    expect(result.lastExitCode).toBe(0);
    expect(result.lastHttpCode).toBeNull();
    expect(result.message).toBe('ok');
  });

  it('toJSON trả về object schema-compliant', () => {
    const result = new RetryResult({
      success: false,
      attempts: 2,
      lastExitCode: 1,
      lastHttpCode: '500',
      message: 'fail',
    });
    expect(result.toJSON()).toEqual({
      success: false,
      attempts: 2,
      lastExitCode: 1,
      lastHttpCode: '500',
      message: 'fail',
    });
  });

  it('ném khi message rỗng', () => {
    expect(
      () =>
        new RetryResult({
          success: true,
          attempts: 1,
          lastExitCode: 0,
          lastHttpCode: null,
          message: '',
        }),
    ).toThrow();
  });
});
