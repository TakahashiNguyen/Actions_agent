import { z } from 'zod';

import type { Solution } from './Solution';

export type SdLCPhase =
  | 'intake'
  | 'requirements'
  | 'design'
  | 'security'
  | 'implementation'
  | 'test'
  | 'review';

export interface SdLCStateProps {
  version: number;
  issue: number;
  phase: SdLCPhase;
  autoStep: number;
  solutions: Solution[];
  selected?: number | null;
  combinedPr?: number | null;
  remediation: Record<string, unknown>;
  updatedAt: string;
  updatedBy: string;
}

export const SdLCStateSchema = z.object({
  version: z.number().int().positive(),
  issue: z.number().int().positive(),
  phase: z.enum([
    'intake',
    'requirements',
    'design',
    'security',
    'implementation',
    'test',
    'review',
  ]),
  autoStep: z.number().int().nonnegative(),
  solutions: z.array(z.any()),
  selected: z.union([z.number(), z.null()]).optional(),
  combinedPr: z.union([z.number(), z.null()]).optional(),
  remediation: z.record(z.any()),
  updatedAt: z.string().datetime(),
  updatedBy: z.string().min(1),
});

export class SdLCState {
  private readonly version: number;
  private readonly issue: number;
  private readonly phase: SdLCPhase;
  private readonly autoStep: number;
  private readonly solutions: Solution[];
  private readonly selected: number | null;
  private readonly combinedPr: number | null;
  private readonly remediation: Record<string, unknown>;
  private readonly updatedAt: string;
  private readonly updatedBy: string;

  constructor(props: SdLCStateProps) {
    const parsed = SdLCStateSchema.parse(props);
    this.version = parsed.version;
    this.issue = parsed.issue;
    this.phase = parsed.phase;
    this.autoStep = parsed.autoStep;
    this.solutions = props.solutions;
    this.selected = parsed.selected ?? null;
    this.combinedPr = parsed.combinedPr ?? null;
    this.remediation = parsed.remediation;
    this.updatedAt = parsed.updatedAt;
    this.updatedBy = parsed.updatedBy;
  }

  getVersion(): number {
    return this.version;
  }
  getIssue(): number {
    return this.issue;
  }
  getPhase(): SdLCPhase {
    return this.phase;
  }
  getAutoStep(): number {
    return this.autoStep;
  }
  getSolutions(): Solution[] {
    return this.solutions;
  }
  getSelected(): number | null {
    return this.selected;
  }
  getCombinedPr(): number | null {
    return this.combinedPr;
  }
  getRemediation(): Record<string, unknown> {
    return this.remediation;
  }
  getUpdatedAt(): string {
    return this.updatedAt;
  }
  getUpdatedBy(): string {
    return this.updatedBy;
  }

  toJSON(): unknown {
    return SdLCStateSchema.parse({
      version: this.version,
      issue: this.issue,
      phase: this.phase,
      autoStep: this.autoStep,
      solutions: this.solutions.map(s => s.toJSON()),
      selected: this.selected,
      combinedPr: this.combinedPr,
      remediation: this.remediation,
      updatedAt: this.updatedAt,
      updatedBy: this.updatedBy,
    });
  }
}
