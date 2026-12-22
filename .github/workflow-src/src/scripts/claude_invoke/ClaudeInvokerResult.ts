import { z } from 'zod';

export interface ClaudeInvokerResultProps {
  role: string;
  success: boolean;
  output?: string;
  error?: string;
  durationMs: number;
}

export const ClaudeInvokerResultSchema = z.object({
  role: z.string().min(1),
  success: z.boolean(),
  output: z.string().optional(),
  error: z.string().optional(),
  durationMs: z.number().int().nonnegative(),
});

export class ClaudeInvokerResult {
  public readonly role: string;
  public readonly success: boolean;
  public readonly output?: string;
  public readonly error?: string;
  public readonly durationMs: number;

  constructor(props: ClaudeInvokerResultProps) {
    const parsed = ClaudeInvokerResultSchema.parse(props);
    this.role = parsed.role;
    this.success = parsed.success;
    this.output = parsed.output;
    this.error = parsed.error;
    this.durationMs = parsed.durationMs;
  }

  toJSON(): unknown {
    return ClaudeInvokerResultSchema.parse({
      role: this.role,
      success: this.success,
      output: this.output,
      error: this.error,
      durationMs: this.durationMs,
    });
  }
}
