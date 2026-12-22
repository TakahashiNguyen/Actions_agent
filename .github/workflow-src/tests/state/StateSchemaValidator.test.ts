import { describe, it, expect } from 'vitest';
import { StateSchemaValidator } from '../../src/scripts/state/StateSchemaValidator';
import { StatePhase } from '../../src/scripts/state/StatePhase';

const validator = new StateSchemaValidator();

const validState = {
  version: 1,
  issue: 42,
  phase: StatePhase.INTAKE,
  auto_step: 0,
  solutions: [
    {
      id: 1,
      branch: 'feature/abc',
      pr: 10,
      status: 'open',
      gate: 'pending',
      rounds: 0,
    },
  ],
  selected: null,
  combined_pr: null,
  remediation: {},
  updated_at: '2026-01-01T00:00:00.000Z',
  updated_by: 'bot',
};

describe('StateSchemaValidator', () => {
  it('validate trả success true với state hợp lệ', () => {
    const result = validator.validate(validState);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.updated_by).toBe('bot');
  });

  it('isValid trả true với state hợp lệ', () => {
    expect(validator.isValid(validState)).toBe(true);
  });

  it('isValid trả false với state thiếu trường', () => {
    const { updated_by, ...rest } = validState;
    expect(validator.isValid(rest)).toBe(false);
  });

  it('isValid trả false với phase không hợp lệ', () => {
    expect(
      validator.isValid({ ...validState, phase: 'closed' as any }),
    ).toBe(false);
  });

  it('isValid trả false với dữ liệu không phải object', () => {
    expect(validator.isValid(null)).toBe(false);
    expect(validator.isValid(undefined)).toBe(false);
    expect(validator.isValid('text')).toBe(false);
    expect(validator.isValid(42)).toBe(false);
  });

  it('validate trả success false và error khi sai schema', () => {
    const result = validator.validate({ not: 'a-state' });
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error).toBeDefined();
  });
});
