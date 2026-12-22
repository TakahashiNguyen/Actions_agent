import type { StatePhase } from './StatePhase';

export type SolutionStatus =
  | 'open'
  | 'choosing'
  | 'selected'
  | 'rejected'
  | 'combined'
  | 'failed'
  | 'gate-fail';

export type SolutionGate = 'pending' | 'pass' | 'fail' | 'not-run';

export interface SolutionEntry {
  id: number;
  branch: string;
  pr: number;
  status: SolutionStatus;
  gate: SolutionGate;
  rounds: number;
}

export interface StateProps {
  version: number;
  issue: number;
  phase: StatePhase;
  auto_step: number;
  solutions: SolutionEntry[];
  selected: number | null;
  combined_pr: number | null;
  remediation: Record<string, unknown>;
  updated_at: string;
  updated_by: string;
}
