import { z } from 'zod';

export type SolutionStatus =
  | 'open'
  | 'choosing'
  | 'selected'
  | 'rejected'
  | 'combined'
  | 'failed'
  | 'gate-fail';
export type SolutionGate = 'pending' | 'pass' | 'fail' | 'not-run';

export interface SolutionProps {
  id: number;
  branch: string;
  pr?: number;
  status: SolutionStatus;
  gate: SolutionGate;
  rounds: number;
}

export const SolutionSchema = z.object({
  id: z.number().int().positive(),
  branch: z.string().min(1),
  pr: z.number().int().positive().optional(),
  status: z.enum([
    'open',
    'choosing',
    'selected',
    'rejected',
    'combined',
    'failed',
    'gate-fail',
  ]),
  gate: z.enum(['pending', 'pass', 'fail', 'not-run']),
  rounds: z.number().int().nonnegative(),
});

export class Solution {
  private readonly id: number;
  private readonly branch: string;
  private readonly pr?: number;
  private readonly status: SolutionStatus;
  private readonly gate: SolutionGate;
  private readonly rounds: number;

  constructor(props: SolutionProps) {
    const parsed = SolutionSchema.parse(props);
    this.id = parsed.id;
    this.branch = parsed.branch;
    this.pr = parsed.pr;
    this.status = parsed.status;
    this.gate = parsed.gate;
    this.rounds = parsed.rounds;
  }

  getId(): number {
    return this.id;
  }
  getBranch(): string {
    return this.branch;
  }
  getPr(): number | undefined {
    return this.pr;
  }
  getStatus(): SolutionStatus {
    return this.status;
  }
  getGate(): SolutionGate {
    return this.gate;
  }
  getRounds(): number {
    return this.rounds;
  }

  toJSON(): unknown {
    return SolutionSchema.parse({
      id: this.id,
      branch: this.branch,
      pr: this.pr,
      status: this.status,
      gate: this.gate,
      rounds: this.rounds,
    });
  }
}
