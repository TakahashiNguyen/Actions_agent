import { describe, expect, it } from 'vitest';

import { RetryResult } from '../../src/scripts/retry/RetryResult';

describe('RetryResult', () => {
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
