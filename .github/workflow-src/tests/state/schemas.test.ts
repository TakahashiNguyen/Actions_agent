import { describe, expect, it } from 'vitest';
import { z } from 'zod';

import { ValidCommands } from '../../src/validation/schemas';

const validCommands = [
  '/po',
  '/architect',
  '/security',
  '/devops',
  '/dev',
  '/tester',
  '/qa',
  '/auto',
  '/help',
];

describe('validation/schemas (ValidCommands)', () => {
  it('chấp nhận tất cả lệnh hợp lệ', () => {
    for (const cmd of validCommands) {
      expect(() => ValidCommands.parse(cmd)).not.toThrow();
    }
  });

  it('infer type ValidCommand chứa các lệnh', () => {
    expect(ValidCommands.parse('/dev')).toBe('/dev');
    expect(ValidCommands.parse('/merge')).toBe('/merge');
  });

  it('từ chối lệnh không hợp lệ', () => {
    expect(() => ValidCommands.parse('/invalid')).toThrow(z.ZodError);
    expect(() => ValidCommands.parse('')).toThrow(z.ZodError);
    expect(() => ValidCommands.parse('/DEV')).toThrow(z.ZodError);
    expect(() => ValidCommands.parse(null)).toThrow(z.ZodError);
  });
});
