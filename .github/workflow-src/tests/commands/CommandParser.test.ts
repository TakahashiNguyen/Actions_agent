import { describe, expect, it } from 'vitest';

import { CommandParser } from '../../src/scripts/commands/CommandParser';

describe('CommandParser', () => {
  const parser = new CommandParser();

  it('parse thành công lệnh /po', () => {
    const c = parser.parseCommand('/po làm rõ yêu cầu');
    expect(c).not.toBeNull();
    expect(c?.getType()).toBe('/po');
    expect(c?.getRaw()).toBe('/po làm rõ yêu cầu');
  });

  it('phân biệt không hoa thường', () => {
    const c = parser.parseCommand('/PO');
    expect(c?.getType()).toBe('/po');
  });

  it('trả null khi body không có lệnh', () => {
    expect(parser.parseCommand('chào bạn')).toBeNull();
  });

  it('trả null khi lệnh không hợp lệ', () => {
    expect(parser.parseCommand('/xyz')).toBeNull();
  });

  it('lấy lệnh đầu tiên bắt đầu bằng "/"', () => {
    const c = parser.parseCommand('mô tả\n/dev implement code\n/qa sau đó');
    expect(c?.getType()).toBe('/dev');
  });

  it('parse thành công /architect new (argument trích bởi extractArgument)', () => {
    const c = parser.parseCommand('/architect new ý tưởng mới');
    expect(c).not.toBeNull();
    expect(c?.getType()).toBe('/architect');
    expect(c?.getRaw()).toBe('/architect new ý tưởng mới');
  });
});
