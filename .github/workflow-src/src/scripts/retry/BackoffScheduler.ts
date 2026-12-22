import * as crypto from 'crypto';
import * as z from 'zod';

export interface BackoffSchedulerProps {
  maxSleepSeconds?: number;
}

export const BackoffSchedulerSchema = z.object({
  maxSleepSeconds: z.number().int().positive().optional(),
});

export class BackoffScheduler {
  private readonly maxSleepSeconds: number;

  constructor(props: BackoffSchedulerProps = {}) {
    const parsed = BackoffSchedulerSchema.parse(props);
    this.maxSleepSeconds = parsed.maxSleepSeconds ?? 30;
  }

  // Tính thời gian ngủ (giây): base * 2^(attempt-2), tối đa maxSleepSeconds,
  // cộng jitter 0..2s. Giữ vững với logic bash: attempt truyền vào đã tăng
  // (2 => backoff = base, 3 => base*2, ...).
  compute(baseSeconds: number, attempt: number): number {
    const validatedBase = z.number().nonnegative().parse(baseSeconds);
    const validatedAttempt = z.number().int().parse(attempt);

    const exponent = validatedAttempt - 2;
    let backoff: number;
    if (exponent <= 0) {
      backoff = exponent === 0 ? validatedBase : 0;
    } else {
      backoff = validatedBase;
      for (let i = 1; i <= exponent; i++) {
        backoff *= 2;
        if (backoff > this.maxSleepSeconds) {
          backoff = this.maxSleepSeconds;
          break;
        }
      }
    }

    const jitter = crypto.randomInt(0, 3); // 0, 1 hoặc 2
    let total = backoff + jitter;
    if (total > this.maxSleepSeconds) {
      total = this.maxSleepSeconds;
    }
    if (total < 0) {
      total = 0;
    }
    return total;
  }
}
