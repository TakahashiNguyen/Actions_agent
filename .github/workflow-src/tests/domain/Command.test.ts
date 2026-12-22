import { describe, expect, it } from 'vitest';

import { CommandType } from '../../src/domain/CommandType';
import { Command, CommandSchema } from '../../src/scripts/commands';

describe('Command', () => {
  it('parse thành công với đầu vào hợp lệ', () => {
    const parsed = CommandSchema.parse({ type: CommandType.PO, raw: '/po' });
    expect(parsed.type).toBe(CommandType.PO);
    expect(parsed.raw).toBe('/po');
  });

  it('parse thành công với argument tùy chọn', () => {
    const parsed = CommandSchema.parse({
      type: CommandType.DEV,
      raw: '/dev',
      argument: 'src',
    });
    expect(parsed.argument).toBe('src');
  });

  it('ném lỗi khi raw rỗng', () => {
    expect(() =>
      CommandSchema.parse({ type: CommandType.PO, raw: '' }),
    ).toThrow();
  });

  it('ném lỗi khi type không hợp lệ', () => {
    expect(() =>
      CommandSchema.parse({ type: 'invalid', raw: '/po' }),
    ).toThrow();
  });

  it('tạo instance và getter trả về đúng giá trị', () => {
    const cmd = new Command({
      type: CommandType.AUTO,
      raw: '/auto',
      argument: 'run',
    });
    expect(cmd.getType()).toBe(CommandType.AUTO);
    expect(cmd.getRaw()).toBe('/auto');
    expect(cmd.getArgument()).toBe('run');
  });

  it('getArgument trả về undefined khi không có argument', () => {
    const cmd = new Command({ type: CommandType.HELP, raw: '/help' });
    expect(cmd.getArgument()).toBeUndefined();
  });

  it('toJSON trả về object chuẩn', () => {
    const cmd = new Command({ type: CommandType.MERGE, raw: '/merge' });
    expect(cmd.toJSON()).toEqual({
      type: CommandType.MERGE,
      raw: '/merge',
      argument: undefined,
    });
  });
});
