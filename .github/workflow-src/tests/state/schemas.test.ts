import { describe, it, expect } from 'vitest';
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
  '/choose',
  '/combine',
  '/new',
  '/help',
];

describe('validation/schemas (ValidCommands)', () => {
  it('chấp nhận tất cả lệnh hợp lệ', () => {
    for (const cmd of validCommands) {
      expect(() => ValidCommands.parse(cmd)).not.toThrow();
    }
  });

  it('infer type ValidCommand chứa các lệnh', () => {
    type ValidCommand = z.infer<typeof ValidCommands>;
    const cmd: ValidCommand = '/dev';
    expect(validCommands).toContain(cmd);
  });

  it('từ chối lệnh không hợp lệ', () => {
    expect(() => ValidCommands.parse('/invalid')).toThrow(z.ZodError);
    expect(() => ValidCommands.parse('')).toThrow(z.ZodError);
    expect(() => ValidCommands.parse('/DEV')).toThrow(z.ZodError);
    expect(() => ValidCommands.parse(null as any)).toThrow(z.ZodError);
  });
});
