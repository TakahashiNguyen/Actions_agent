import { describe, expect, it } from 'vitest';

import type {
  SolutionEntry,
  SolutionGate,
  SolutionStatus,
  StateProps,
} from '../../src/scripts/state/StateModels';
import { StatePhase } from '../../src/scripts/state/StatePhase';

describe('StateModels (interfaces)', () => {
  const entry: SolutionEntry = {
    id: 1,
    branch: 'feature/abc',
    pr: 10,
    status: 'open',
    gate: 'pending',
    rounds: 0,
  };

  const state: StateProps = {
    version: 1,
    issue: 42,
    phase: StatePhase.INTAKE,
    auto_step: 0,
    solutions: [entry],
    selected: null,
    combined_pr: null,
    remediation: { note: 'chưa có' },
    updated_at: '2026-01-01T00:00:00.000Z',
    updated_by: 'bot',
  };

  it('SolutionEntry đủ trường bắt buộc', () => {
    expect(entry.id).toBe(1);
    expect(entry.branch).toBe('feature/abc');
    expect(entry.pr).toBe(10);
    expect(entry.status).toBe('open');
    expect(entry.gate).toBe('pending');
    expect(entry.rounds).toBe(0);
  });

  it('StateProps đủ trường bắt buộc', () => {
    expect(state.version).toBe(1);
    expect(state.issue).toBe(42);
    expect(state.phase).toBe(StatePhase.INTAKE);
    expect(state.auto_step).toBe(0);
    expect(state.solutions).toEqual([entry]);
    expect(state.selected).toBeNull();
    expect(state.combined_pr).toBeNull();
    expect(state.remediation).toEqual({ note: 'chưa có' });
    expect(state.updated_at).toBe('2026-01-01T00:00:00.000Z');
    expect(state.updated_by).toBe('bot');
  });

  it('SolutionStatus nhận các giá trị hợp lệ', () => {
    const statuses: SolutionStatus[] = [
      'open',
      'choosing',
      'selected',
      'rejected',
      'combined',
      'failed',
      'gate-fail',
    ];
    expect(statuses).toHaveLength(7);
  });

  it('SolutionGate nhận các giá trị hợp lệ', () => {
    const gates: SolutionGate[] = ['pending', 'pass', 'fail', 'not-run'];
    expect(gates).toHaveLength(4);
  });

  it('selected và combined_pr có thể là số hoặc null', () => {
    const withNumber: StateProps = { ...state, selected: 3, combined_pr: 7 };
    expect(withNumber.selected).toBe(3);
    expect(withNumber.combined_pr).toBe(7);

    const withNull: StateProps = {
      ...state,
      selected: null,
      combined_pr: null,
    };
    expect(withNull.selected).toBeNull();
    expect(withNull.combined_pr).toBeNull();
  });
});
