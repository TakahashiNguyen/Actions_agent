import { describe, it, expect } from 'vitest';
import { CommandValidator } from '../../src/scripts/commands/CommandValidator';

describe('CommandValidator', () => {
  const validator = new CommandValidator();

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
    '/merge',
    '/help',
  ];

  it.each(validCommands)('chấp nhận lệnh hợp lệ %s', (cmd) => {
    expect(validator.validate(cmd)).toEqual({ valid: true });
  });

  it('từ chối lệnh không hợp lệ và gợi ý lỗi tiếng Việt', () => {
    const result = validator.validate('/xyz');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('Lệnh không hợp lệ: /xyz');
    expect(result.error).toContain('/po');
    expect(result.error).toContain('/help');
  });

  it('từ chối chuỗi rỗng', () => {
    const result = validator.validate('');
    expect(result.valid).toBe(false);
    expect(result.error).toContain('Lệnh không hợp lệ: ');
  });

  it('phân biệt hoa thường theo chính xác giá trị enum', () => {
    expect(validator.validate('/PO').valid).toBe(false);
    expect(validator.validate('/Po').valid).toBe(false);
  });
});
