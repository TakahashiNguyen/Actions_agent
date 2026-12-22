import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { StatePhase } from '../../src/scripts/state/StatePhase';
import {
  SolutionEntrySchema,
  StateSchema,
} from '../../src/scripts/state/StateSchema';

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
  remediation: { note: 'chưa có' },
  updated_at: '2026-01-01T00:00:00.000Z',
  updated_by: 'bot',
};

describe('StateSchema', () => {
  it('parse thành công state hợp lệ', () => {
    const result = StateSchema.parse(validState);
    expect(result.version).toBe(1);
    expect(result.issue).toBe(42);
    expect(result.phase).toBe(StatePhase.INTAKE);
    expect(result.solutions).toHaveLength(1);
    expect(result.selected).toBeNull();
    expect(result.combined_pr).toBeNull();
    expect(result.updated_by).toBe('bot');
  });

  it('safeParse thành công state hợp lệ', () => {
    const result = StateSchema.safeParse(validState);
    expect(result.success).toBe(true);
    if (result.success) expect(result.data.updated_by).toBe('bot');
  });

  it('từ chối thiếu trường bắt buộc version', () => {
    const rest = { ...validState };
    delete rest.version;
    expect(() => StateSchema.parse(rest)).toThrow(z.ZodError);
  });

  it('từ chối thiếu trường bắt buộc issue', () => {
    const rest = { ...validState };
    delete rest.issue;
    expect(() => StateSchema.parse(rest)).toThrow(z.ZodError);
  });

  it('từ chối thiếu trường bắt buộc phase', () => {
    const rest = { ...validState };
    delete rest.phase;
    expect(() => StateSchema.parse(rest)).toThrow(z.ZodError);
  });

  it('từ chối thiếu trường bắt buộc updated_by', () => {
    const rest = { ...validState };
    delete rest.updated_by;
    expect(() => StateSchema.parse(rest)).toThrow(z.ZodError);
  });

  it('từ chối version không phải số nguyên dương', () => {
    expect(() => StateSchema.parse({ ...validState, version: 0 })).toThrow(
      z.ZodError,
    );
    expect(() => StateSchema.parse({ ...validState, version: -1 })).toThrow(
      z.ZodError,
    );
    expect(() => StateSchema.parse({ ...validState, version: 1.5 })).toThrow(
      z.ZodError,
    );
  });

  it('từ chối phase không hợp lệ', () => {
    expect(() => StateSchema.parse({ ...validState, phase: 'closed' })).toThrow(
      z.ZodError,
    );
  });

  it('từ chối updated_at không phải datetime', () => {
    expect(() =>
      StateSchema.parse({ ...validState, updated_at: 'not-a-date' }),
    ).toThrow(z.ZodError);
  });

  it('từ chối updated_by rỗng', () => {
    expect(() => StateSchema.parse({ ...validState, updated_by: '' })).toThrow(
      z.ZodError,
    );
  });

  it('từ chối selected không phải số hoặc null', () => {
    expect(() => StateSchema.parse({ ...validState, selected: 'abc' })).toThrow(
      z.ZodError,
    );
  });
});

describe('SolutionEntrySchema', () => {
  const validEntry = {
    id: 1,
    branch: 'feature/abc',
    pr: 10,
    status: 'open',
    gate: 'pending',
    rounds: 0,
  };

  it('parse thành công entry hợp lệ', () => {
    const result = SolutionEntrySchema.parse(validEntry);
    expect(result.id).toBe(1);
    expect(result.status).toBe('open');
  });

  it('từ chối id không phải số nguyên dương', () => {
    expect(() => SolutionEntrySchema.parse({ ...validEntry, id: 0 })).toThrow(
      z.ZodError,
    );
    expect(() => SolutionEntrySchema.parse({ ...validEntry, id: -1 })).toThrow(
      z.ZodError,
    );
    expect(() => SolutionEntrySchema.parse({ ...validEntry, id: 1.5 })).toThrow(
      z.ZodError,
    );
  });

  it('từ chối branch rỗng', () => {
    expect(() =>
      SolutionEntrySchema.parse({ ...validEntry, branch: '' }),
    ).toThrow(z.ZodError);
  });

  it('từ chối status không hợp lệ', () => {
    expect(() =>
      SolutionEntrySchema.parse({
        ...validEntry,
        status: 'unknown',
      }),
    ).toThrow(z.ZodError);
  });

  it('từ chối gate không hợp lệ', () => {
    expect(() =>
      SolutionEntrySchema.parse({ ...validEntry, gate: 'ok' }),
    ).toThrow(z.ZodError);
  });

  it('từ chối rounds âm', () => {
    expect(() =>
      SolutionEntrySchema.parse({ ...validEntry, rounds: -1 }),
    ).toThrow(z.ZodError);
  });
});
