import { z } from 'zod';

export interface RoleResultProps {
  role: string;
  success: boolean;
  output?: string;
  error?: string;
  durationMs: number;
}

export const RoleResultSchema = z.object({
  role: z.string().min(1),
  success: z.boolean(),
  output: z.string().optional(),
  error: z.string().optional(),
  durationMs: z.number().int().nonnegative(),
});

export class RoleResult {
  private readonly role: string;
  private readonly success: boolean;
  private readonly output?: string;
  private readonly error?: string;
  private readonly durationMs: number;

  constructor(props: RoleResultProps) {
    const parsed = RoleResultSchema.parse(props);
    this.role = parsed.role;
    this.success = parsed.success;
    this.output = parsed.output;
    this.error = parsed.error;
    this.durationMs = parsed.durationMs;
  }

  getRole(): string {
    return this.role;
  }
  isSuccess(): boolean {
    return this.success;
  }
  getOutput(): string | undefined {
    return this.output;
  }
  getError(): string | undefined {
    return this.error;
  }
  getDurationMs(): number {
    return this.durationMs;
  }

  toJSON(): unknown {
    return RoleResultSchema.parse({
      role: this.role,
      success: this.success,
      output: this.output,
      error: this.error,
      durationMs: this.durationMs,
    });
  }
}
