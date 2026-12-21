import type { GhApiLike } from './GhApiClient';
import type { SolutionEntry, StateProps } from './StateModels';
import { StatePhase } from './StatePhase';

interface PullItem {
  id: number;
  branch: string;
  status:
    | 'open'
    | 'choosing'
    | 'selected'
    | 'rejected'
    | 'combined'
    | 'failed'
    | 'gate-fail';
  gate: 'pending' | 'pass' | 'fail' | 'not-run';
  rounds: number;
}

export class StateFallback {
  private readonly gh: GhApiLike;

  constructor(gh: GhApiLike) {
    this.gh = gh;
  }

  async build(repository: string, issueNumber: number): Promise<StateProps> {
    const labels = await this.readLabels(repository, issueNumber);
    const solutions = await this.readSolutions(repository, issueNumber);

    let phase = StatePhase.INTAKE;
    let autoStep = 1;
    if (labels.includes('sdlc:awaiting-selection')) {
      phase = StatePhase.AWAITING_SELECTION;
      autoStep = 8;
    } else if (labels.includes('sdlc:implementing')) {
      phase = StatePhase.IMPLEMENTATION;
    } else if (labels.includes('sdlc:security-review')) {
      phase = StatePhase.SECURITY;
    } else if (labels.includes('sdlc:testing')) {
      phase = StatePhase.TEST;
    } else if (labels.includes('sdlc:ready-for-review')) {
      phase = StatePhase.REVIEW;
    }

    return {
      version: 1,
      issue: issueNumber,
      phase,
      auto_step: autoStep,
      solutions,
      selected: null,
      combined_pr: null,
      remediation: {},
      updated_at: new Date().toISOString(),
      updated_by: 'state-fallback',
    };
  }

  private async readLabels(
    repository: string,
    issueNumber: number,
  ): Promise<string[]> {
    const raw = await this.gh.listLabels(repository, issueNumber);
    return raw
      .split('\n')
      .map(line => line.trim())
      .filter(name => name.length > 0);
  }

  private async readSolutions(
    repository: string,
    issueNumber: number,
  ): Promise<SolutionEntry[]> {
    const raw = await this.gh.listPulls(repository, issueNumber);
    let items: PullItem[];
    try {
      items = JSON.parse(raw);
    } catch {
      items = [];
    }
    if (!Array.isArray(items)) {
      items = [];
    }
    return items.map(item => ({
      id: item.id,
      branch: item.branch,
      pr: item.id,
      status: item.status,
      gate: item.gate,
      rounds: item.rounds,
    }));
  }
}
