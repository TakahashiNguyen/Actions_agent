import * as z from 'zod';

import { BackoffScheduler } from './BackoffScheduler';
import { RetryResult } from './RetryResult';

export interface RetryExecutorOptions {
  maxAttempts: number;
  baseSeconds: number;
}

export const RetryExecutorOptionsSchema = z.object({
  maxAttempts: z.number().int().positive(),
  baseSeconds: z.number().nonnegative(),
});

export type CommandFn = () => Promise<number>;

// Thực thi lệnh với retry dựa trên mã thoát (exit code), giữ logic tương đương
// với `with_retry` trong retry.sh: thành công khi exit code 0, ngược lại retry
// đến khi hết số lần thử.
export class RetryExecutor {
  private readonly maxAttempts: number;
  private readonly baseSeconds: number;
  private readonly scheduler: BackoffScheduler;

  constructor(options: RetryExecutorOptions, scheduler?: BackoffScheduler) {
    const parsed = RetryExecutorOptionsSchema.parse(options);
    this.maxAttempts = parsed.maxAttempts;
    this.baseSeconds = parsed.baseSeconds;
    this.scheduler = scheduler ?? new BackoffScheduler();
  }

  async execute(cmd: CommandFn): Promise<RetryResult> {
    let attempt = 1;
    let lastExitCode: number | null = null;

    while (attempt <= this.maxAttempts) {
      lastExitCode = await cmd();
      if (lastExitCode === 0) {
        const message = `Thành công lần thử ${attempt}`;
        console.error(message);
        return new RetryResult({
          success: true,
          attempts: attempt,
          lastExitCode,
          lastHttpCode: null,
          message,
        });
      }

      attempt++;
      if (attempt > this.maxAttempts) {
        break;
      }

      const sleepSeconds = this.scheduler.compute(this.baseSeconds, attempt);
      console.error(`Ngủ ${sleepSeconds}s trước lần thử ${attempt}`);
      await new Promise<void>(resolve =>
        setTimeout(resolve, sleepSeconds * 1000),
      );
    }

    const rc = lastExitCode ?? 0;
    const message = `Lỗi: lệnh thất bại sau ${this.maxAttempts} lần thử, rc=${rc}`;
    console.error(message);
    return new RetryResult({
      success: false,
      attempts: this.maxAttempts,
      lastExitCode: rc,
      lastHttpCode: null,
      message,
    });
  }
}
