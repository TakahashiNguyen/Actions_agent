import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  ClaudeInvokerResult,
  ClaudeInvokerResultSchema,
} from '../../src/scripts/claude_invoke/ClaudeInvokerResult';

describe('ClaudeInvokerResult', () => {
  describe('schema parse', () => {
    it('thoát (vứt) dữ liệu thừa không có trong schema', () => {
      const parsed = ClaudeInvokerResultSchema.parse({
        role: 'architect',
        success: true,
        output: 'ok',
        durationMs: 123,
        extra: 'should-be-dropped',
      });
      expect(parsed).not.toHaveProperty('extra');
    });

    it('chống role rỗng (min 1 ký tự)', () => {
      expect(() =>
        ClaudeInvokerResultSchema.parse({
          role: '',
          success: true,
          durationMs: 0,
        }),
      ).toThrow();
    });

    it('chống durationMs âm và không phải integer', () => {
      const base = { role: 'a', success: false, durationMs: 0 };
      expect(() =>
        ClaudeInvokerResultSchema.parse({ ...base, durationMs: -1 }),
      ).toThrow();
      expect(() =>
        ClaudeInvokerResultSchema.parse({ ...base, durationMs: 1.5 }),
      ).toThrow();
    });

    it('output/error là optional', () => {
      const parsed = ClaudeInvokerResultSchema.parse({
        role: 'a',
        success: true,
        durationMs: 0,
      });
      expect(parsed.output).toBeUndefined();
      expect(parsed.error).toBeUndefined();
    });
  });

  describe('getter / instance', () => {
    it('truy cập các trường sau khi khởi tạo', () => {
      const r = new ClaudeInvokerResult({
        role: 'reviewer',
        success: false,
        error: 'timeout',
        durationMs: 42,
      });
      expect(r.role).toBe('reviewer');
      expect(r.success).toBe(false);
      expect(r.error).toBe('timeout');
      expect(r.durationMs).toBe(42);
      expect(r.output).toBeUndefined();
    });

    it('constructor chống dữ liệu hợp lệ (zod)', () => {
      expect(() =>
        new ClaudeInvokerResult({ role: '', success: true, durationMs: 0 }),
      ).toThrow();
    });
  });

  describe('toJSON', () => {
    it('trả về object plain với đúng các trường', () => {
      const r = new ClaudeInvokerResult({
        role: 'coder',
        success: true,
        output: 'done',
        durationMs: 10,
      });
      expect(r.toJSON()).toEqual({
        role: 'coder',
        success: true,
        output: 'done',
        error: undefined,
        durationMs: 10,
      });
    });

    it('JSON.stringify không chứa lỗi (đầy đủ serialization)', () => {
      const r = new ClaudeInvokerResult({
        role: 'a',
        success: false,
        error: 'boom',
        durationMs: 1,
      });
      expect(JSON.parse(JSON.stringify(r))).toEqual({
        role: 'a',
        success: false,
        error: 'boom',
        durationMs: 1,
      });
    });
  });
});
