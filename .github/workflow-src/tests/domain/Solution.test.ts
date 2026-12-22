import { describe, expect, it } from 'vitest';

import { Solution, SolutionSchema } from '../../src/domain/Solution';

describe('Solution', () => {
  it('parse thành công với đầu vào hợp lệ', () => {
    const parsed = SolutionSchema.parse({
      id: 1,
      branch: 'main',
      status: 'open',
      gate: 'pending',
      rounds: 0,
    });
    expect(parsed.id).toBe(1);
    expect(parsed.branch).toBe('main');
    expect(parsed.status).toBe('open');
    expect(parsed.gate).toBe('pending');
    expect(parsed.rounds).toBe(0);
  });

  it('parse thành công với pr và status khác', () => {
    const parsed = SolutionSchema.parse({
      id: 2,
      branch: 'feature',
      pr: 5,
      status: 'selected',
      gate: 'pass',
      rounds: 3,
    });
    expect(parsed.pr).toBe(5);
  });

  it('ném lỗi khi id không phải int dương', () => {
    expect(() =>
      SolutionSchema.parse({
        id: 0,
        branch: 'main',
        status: 'open',
        gate: 'pending',
        rounds: 0,
      }),
    ).toThrow();
    expect(() =>
      SolutionSchema.parse({
        id: -1,
        branch: 'main',
        status: 'open',
        gate: 'pending',
        rounds: 0,
      }),
    ).toThrow();
  });

  it('ném lỗi khi branch rỗng', () => {
    expect(() =>
      SolutionSchema.parse({
        id: 1,
        branch: '',
        status: 'open',
        gate: 'pending',
        rounds: 0,
      }),
    ).toThrow();
  });

  it('ném lỗi khi status không hợp lệ', () => {
    expect(() =>
      SolutionSchema.parse({
        id: 1,
        branch: 'main',
        status: 'unknown',
        gate: 'pending',
        rounds: 0,
      }),
    ).toThrow();
  });

  it('ném lỗi khi rounds âm', () => {
    expect(() =>
      SolutionSchema.parse({
        id: 1,
        branch: 'main',
        status: 'open',
        gate: 'pending',
        rounds: -1,
      }),
    ).toThrow();
  });

  it('getter trả về đúng giá trị', () => {
    const s = new Solution({
      id: 3,
      branch: 'dev',
      pr: 7,
      status: 'combined',
      gate: 'fail',
      rounds: 2,
    });
    expect(s.getId()).toBe(3);
    expect(s.getBranch()).toBe('dev');
    expect(s.getPr()).toBe(7);
    expect(s.getStatus()).toBe('combined');
    expect(s.getGate()).toBe('fail');
    expect(s.getRounds()).toBe(2);
  });

  it('getPr trả về undefined khi không có pr', () => {
    const s = new Solution({
      id: 1,
      branch: 'main',
      status: 'open',
      gate: 'pending',
      rounds: 0,
    });
    expect(s.getPr()).toBeUndefined();
  });

  it('toJSON trả về object chuẩn', () => {
    const s = new Solution({
      id: 1,
      branch: 'main',
      status: 'open',
      gate: 'pending',
      rounds: 0,
    });
    expect(s.toJSON()).toEqual({
      id: 1,
      branch: 'main',
      pr: undefined,
      status: 'open',
      gate: 'pending',
      rounds: 0,
    });
  });
});
