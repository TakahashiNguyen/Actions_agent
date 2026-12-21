import * as z from 'zod';

export interface RetryResultProps {
  success: boolean;
  attempts: number;
  lastExitCode: number | null;
  lastHttpCode: string | null;
  message: string;
}

export const RetryResultSchema = z.object({
  success: z.boolean(),
  attempts: z.number().int().nonnegative(),
  lastExitCode: z.number().int().nullable(),
  lastHttpCode: z.string().nullable(),
  message: z.string().min(1),
});

export class RetryResult {
  readonly success: boolean;
  readonly attempts: number;
  readonly lastExitCode: number | null;
  readonly lastHttpCode: string | null;
  readonly message: string;

  constructor(props: RetryResultProps) {
    const parsed = RetryResultSchema.parse(props);
    this.success = parsed.success;
    this.attempts = parsed.attempts;
    this.lastExitCode = parsed.lastExitCode;
    this.lastHttpCode = parsed.lastHttpCode;
    this.message = parsed.message;
  }

  isSuccess(): boolean {
    return this.success;
  }

  toJSON(): unknown {
    return RetryResultSchema.parse({
      success: this.success,
      attempts: this.attempts,
      lastExitCode: this.lastExitCode,
      lastHttpCode: this.lastHttpCode,
      message: this.message,
    });
  }
}
