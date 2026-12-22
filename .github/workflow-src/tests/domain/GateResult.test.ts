import { describe, expect, it } from 'vitest';

import { GateResult, GateResultSchema } from '../../src/domain/GateResult';

describe('GateResult', () => {
  it('parse thành công với đầu vào hợp lệ', () => {
    const parsed = GateResultSchema.parse({ gate: 'ci', pass: true });
    expect(parsed.gate).toBe('ci');
    expect(parsed.pass).toBe(true);
  });

  it('parse thành công với details và blockedBy', () => {
    const parsed = GateResultSchema.parse({
      gate: 'security',
      pass: false,
      details: 'lỗi',
      blockedBy: ['a', 'b'],
    });
    expect(parsed.details).toBe('lỗi');
    expect(parsed.blockedBy).toEqual(['a', 'b']);
  });

  it('ném lỗi khi gate không hợp lệ', () => {
    expect(() =>
      GateResultSchema.parse({ gate: 'deploy', pass: true }),
    ).toThrow();
  });

  it('ném lỗi khi pass thiếu', () => {
    expect(() => GateResultSchema.parse({ gate: 'ci' })).toThrow();
  });

  it('getter trả về đúng giá trị', () => {
    const g = new GateResult({
      gate: 'test',
      pass: false,
      details: 'x',
      blockedBy: ['y'],
    });
    expect(g.getGate()).toBe('test');
    expect(g.isPass()).toBe(false);
    expect(g.getDetails()).toBe('x');
    expect(g.getBlockedBy()).toEqual(['y']);
  });

  it('toJSON trả về object chuẩn', () => {
    const g = new GateResult({ gate: 'review', pass: true });
    expect(g.toJSON()).toEqual({
      gate: 'review',
      pass: true,
      details: undefined,
      blockedBy: undefined,
    });
  });
});
