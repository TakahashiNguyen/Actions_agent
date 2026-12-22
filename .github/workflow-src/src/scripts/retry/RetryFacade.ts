import * as z from 'zod';

import { BackoffScheduler } from './BackoffScheduler';
import { HttpRetryExecutor } from './HttpRetryExecutor';
import { RetryExecutor } from './RetryExecutor';
import type { RetryResult } from './RetryResult';

export const RetryFacadeOptionsSchema = z.object({
  maxAttempts: z.number().int().positive(),
  baseSeconds: z.number().nonnegative(),
});

export type RetryFacadeOptions = z.infer<typeof RetryFacadeOptionsSchema>;

// Facade điều phối retry: thường dùng exit-code retry, và HTTP retry khi cần.
export class RetryFacade {
  private readonly options: RetryFacadeOptions;
  private readonly scheduler: BackoffScheduler;
  private readonly retryExecutor: RetryExecutor;
  private readonly httpRetryExecutor: HttpRetryExecutor;

  constructor(options: RetryFacadeOptions) {
    const parsed = RetryFacadeOptionsSchema.parse(options);
    this.options = parsed;
    this.scheduler = new BackoffScheduler();
    this.retryExecutor = new RetryExecutor(this.options, this.scheduler);
    this.httpRetryExecutor = new HttpRetryExecutor(
      this.options,
      this.scheduler,
    );
  }

  getScheduler(): BackoffScheduler {
    return this.scheduler;
  }

  async execute(cmd: () => Promise<number>): Promise<RetryResult> {
    return this.retryExecutor.execute(cmd);
  }

  async executeHttp(cmd: () => Promise<string>): Promise<RetryResult> {
    return this.httpRetryExecutor.execute(cmd);
  }

  async sleepSeconds(baseSeconds: number, attempt: number): Promise<number> {
    const seconds = this.scheduler.compute(baseSeconds, attempt);
    await new Promise<void>(resolve => setTimeout(resolve, seconds * 1000));
    return seconds;
  }
}
