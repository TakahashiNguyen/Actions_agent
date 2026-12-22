import { describe, expect, it } from 'vitest';

import { RoleResult, RoleResultSchema } from '../../src/domain/RoleResult';

describe('RoleResult', () => {
  it('parse thành công với đầu vào hợp lệ', () => {
    const parsed = RoleResultSchema.parse({
      role: 'dev',
      success: true,
      durationMs: 100,
    });
    expect(parsed.role).toBe('dev');
    expect(parsed.success).toBe(true);
    expect(parsed.durationMs).toBe(100);
  });

  it('ném lỗi khi role rỗng', () => {
    expect(() =>
      RoleResultSchema.parse({ role: '', success: true, durationMs: 0 }),
    ).toThrow();
  });

  it('ném lỗi khi durationMs âm', () => {
    expect(() =>
      RoleResultSchema.parse({
        role: 'dev',
        success: true,
        durationMs: -1,
      }),
    ).toThrow();
  });

  it('ném lỗi khi durationMs không phải int', () => {
    expect(() =>
      RoleResultSchema.parse({
        role: 'dev',
        success: true,
        durationMs: 1.5,
      }),
    ).toThrow();
  });

  it('getter trả về đúng giá trị', () => {
    const r = new RoleResult({
      role: 'qa',
      success: false,
      output: 'out',
      error: 'err',
      durationMs: 250,
    });
    expect(r.getRole()).toBe('qa');
    expect(r.isSuccess()).toBe(false);
    expect(r.getOutput()).toBe('out');
    expect(r.getError()).toBe('err');
    expect(r.getDurationMs()).toBe(250);
  });

  it('toJSON trả về object chuẩn', () => {
    const r = new RoleResult({ role: 'dev', success: true, durationMs: 10 });
    expect(r.toJSON()).toEqual({
      role: 'dev',
      success: true,
      output: undefined,
      error: undefined,
      durationMs: 10,
    });
  });
});
