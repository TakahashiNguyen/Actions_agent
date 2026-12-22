import { describe, expect, it } from 'vitest';

import { Command, CommandSchema } from '../../src/scripts/commands/Command';
import { CommandType } from '../../src/scripts/commands/CommandType';

describe('Command', () => {
  it('tạo instance hợp lệ và lấy các getter', () => {
    const c = new Command({
      type: CommandType.PO,
      raw: '/po',
      argument: 'cập nhật yêu cầu',
    });
    expect(c.getType()).toBe(CommandType.PO);
    expect(c.getRaw()).toBe('/po');
    expect(c.getArgument()).toBe('cập nhật yêu cầu');
  });

  it('trả undefined argument khi không cung cấp', () => {
    const c = new Command({ type: CommandType.HELP, raw: '/help' });
    expect(c.getArgument()).toBeUndefined();
  });

  it('toJSON trả bản ghi đầy đủ', () => {
    const c = new Command({
      type: CommandType.DEV,
      raw: '/dev implement',
      argument: 'implement',
    });
    expect(c.toJSON()).toEqual({
      type: '/dev',
      raw: '/dev implement',
      argument: 'implement',
    });
  });

  it('CommandSchema từ chối type không hợp lệ', () => {
    expect(() =>
      CommandSchema.parse({
        type: '/invalid',
        raw: '/invalid',
      }),
    ).toThrow();
  });

  it('CommandSchema từ chối raw rỗng', () => {
    expect(() =>
      CommandSchema.parse({ type: CommandType.PO, raw: '' }),
    ).toThrow();
  });
});
