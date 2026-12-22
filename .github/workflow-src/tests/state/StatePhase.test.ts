import { describe, expect, it } from 'vitest';

import { StatePhase } from '../../src/scripts/state/StatePhase';

describe('StatePhase', () => {
  it('có 8 giá trị phase', () => {
    expect(Object.values(StatePhase)).toHaveLength(8);
  });

  it('INTAKE = intake', () => {
    expect(StatePhase.INTAKE).toBe('intake');
  });

  it('AWAITING_SELECTION = awaiting-selection', () => {
    expect(StatePhase.AWAITING_SELECTION).toBe('awaiting-selection');
  });

  it('REQUIREMENTS = requirements', () => {
    expect(StatePhase.REQUIREMENTS).toBe('requirements');
  });

  it('DESIGN = design', () => {
    expect(StatePhase.DESIGN).toBe('design');
  });

  it('SECURITY = security', () => {
    expect(StatePhase.SECURITY).toBe('security');
  });

  it('IMPLEMENTATION = implementation', () => {
    expect(StatePhase.IMPLEMENTATION).toBe('implementation');
  });

  it('TEST = test', () => {
    expect(StatePhase.TEST).toBe('test');
  });

  it('REVIEW = review', () => {
    expect(StatePhase.REVIEW).toBe('review');
  });

  it('không chứa giá trị lạ', () => {
    const valid = new Set([
      'intake',
      'awaiting-selection',
      'requirements',
      'design',
      'security',
      'implementation',
      'test',
      'review',
    ]);
    for (const value of Object.values(StatePhase)) {
      expect(valid.has(value)).toBe(true);
    }
  });
});
