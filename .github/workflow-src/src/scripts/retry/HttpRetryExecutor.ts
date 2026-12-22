import * as z from 'zod';

import { BackoffScheduler } from './BackoffScheduler';
import { RetryResult } from './RetryResult';

export interface HttpRetryExecutorOptions {
  maxAttempts: number;
  baseSeconds: number;
}

export const HttpRetryExecutorOptionsSchema = z.object({
  maxAttempts: z.number().int().positive(),
  baseSeconds: z.number().nonnegative(),
});

// Lệnh trả về mã HTTP (chuỗi) ra stdout.
export type HttpCommandFn = () => Promise<string>;

const RETRYABLE_HTTP_CODES = new Set(['429', '500', '502', '503', '504']);

// Thực thi lệnh với retry dựa trên mã HTTP, giữ logic tương đương với
// `with_retry_http` trong retry.sh: retry khi mã là 429 hoặc 5xx, thành công
// khi mã 2xx, ngược lại trả về lỗi ngay.
export class HttpRetryExecutor {
  private readonly maxAttempts: number;
  private readonly baseSeconds: number;
  private readonly scheduler: BackoffScheduler;

  constructor(options: HttpRetryExecutorOptions, scheduler?: BackoffScheduler) {
    const parsed = HttpRetryExecutorOptionsSchema.parse(options);
    this.maxAttempts = parsed.maxAttempts;
    this.baseSeconds = parsed.baseSeconds;
    this.scheduler = scheduler ?? new BackoffScheduler();
  }

  async execute(cmd: HttpCommandFn): Promise<RetryResult> {
    let attempt = 1;

    while (attempt <= this.maxAttempts) {
      const httpCode = await cmd();

      if (RETRYABLE_HTTP_CODES.has(httpCode)) {
        if (attempt >= this.maxAttempts) {
          const message = `Lỗi: HTTP ${httpCode} bỏ qua ${this.maxAttempts} lần thử`;
          console.error(message);
          return new RetryResult({
            success: false,
            attempts: attempt,
            lastExitCode: null,
            lastHttpCode: httpCode,
            message,
          });
        }
        attempt++;
        const sleepSeconds = this.scheduler.compute(this.baseSeconds, attempt);
        console.error(`Ngủ ${sleepSeconds}s trước lần thử ${attempt}`);
        await new Promise<void>(resolve =>
          setTimeout(resolve, sleepSeconds * 1000),
        );
        continue;
      }

      // Không phải mã retryable: kiểm tra thành công 2xx.
      const codeNum = Number(httpCode);
      if (
        /^\d+$/.test(httpCode) &&
        Number.isInteger(codeNum) &&
        codeNum >= 200 &&
        codeNum < 300
      ) {
        const message = `Thành công lần thử ${attempt} (HTTP ${httpCode})`;
        console.error(message);
        return new RetryResult({
          success: true,
          attempts: attempt,
          lastExitCode: null,
          lastHttpCode: httpCode,
          message,
        });
      }

      const message = `Lỗi: phản hồi HTTP không mong đợi "${httpCode}" lần thử ${attempt}`;
      console.error(message);
      return new RetryResult({
        success: false,
        attempts: attempt,
        lastExitCode: null,
        lastHttpCode: httpCode,
        message,
      });
    }

    const message = `Lỗi: HTTP bỏ qua ${this.maxAttempts} lần thử`;
    console.error(message);
    return new RetryResult({
      success: false,
      attempts: this.maxAttempts,
      lastExitCode: null,
      lastHttpCode: null,
      message,
    });
  }
}
