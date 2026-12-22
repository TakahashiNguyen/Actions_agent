import { describe, it, expect } from 'vitest';
import { CommandParser } from '../../src/scripts/cmd/CommandParser';

describe('CommandParser', () => {
  it('trả về toàn bộ dòng lệnh (kể cả args) dưới dạng chữ thường', () => {
    expect(new CommandParser({ body: '/PR 123 ghi_danh' }).parseCommand()).toBe('/pr 123 ghi_danh');
    expect(new CommandParser({ body: '/command' }).parseCommand()).toBe('/command');
  });

  it('bỏ qua dòng không bắt đầu bằng / cho đến khi tìm thấy', () => {
    const body = 'some text\n   /PR 123\nmore';
    expect(new CommandParser({ body }).parseCommand()).toBe('/pr 123');
  });

  it('trả về null khi không có lệnh', () => {
    expect(new CommandParser({ body: 'plain text' }).parseCommand()).toBeNull();
    expect(new CommandParser({ body: '' }).parseCommand()).toBeNull();
    expect(new CommandParser({ body: '\n\n' }).parseCommand()).toBeNull();
  });

  it('xử lý đúng dấu ngắt dòng Windows', () => {
    expect(new CommandParser({ body: 'a\r\n/Pr\r\nb' }).parseCommand()).toBe('/pr');
  });
});
