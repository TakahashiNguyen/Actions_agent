import { z } from 'zod';

export type GateName = 'ci' | 'security' | 'test' | 'review';

export interface GateResultProps {
  gate: GateName;
  pass: boolean;
  details?: string;
  blockedBy?: string[];
}

export const GateResultSchema = z.object({
  gate: z.enum(['ci', 'security', 'test', 'review']),
  pass: z.boolean(),
  details: z.string().optional(),
  blockedBy: z.array(z.string()).optional(),
});

export class GateResult {
  private readonly gate: GateName;
  private readonly pass: boolean;
  private readonly details?: string;
  private readonly blockedBy?: string[];

  constructor(props: GateResultProps) {
    const parsed = GateResultSchema.parse(props);
    this.gate = parsed.gate;
    this.pass = parsed.pass;
    this.details = parsed.details;
    this.blockedBy = parsed.blockedBy;
  }

  getGate(): GateName {
    return this.gate;
  }
  isPass(): boolean {
    return this.pass;
  }
  getDetails(): string | undefined {
    return this.details;
  }
  getBlockedBy(): string[] | undefined {
    return this.blockedBy;
  }

  toJSON(): unknown {
    return GateResultSchema.parse({
      gate: this.gate,
      pass: this.pass,
      details: this.details,
      blockedBy: this.blockedBy,
    });
  }
}
