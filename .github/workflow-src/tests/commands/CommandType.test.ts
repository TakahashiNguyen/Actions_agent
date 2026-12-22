import { describe, it, expect } from 'vitest';
import {
  CommandType,
  ALL_COMMAND_TYPES,
  VALID_COMMANDS,
} from '../../src/scripts/commands/CommandType';

describe('CommandType', () => {
  it('có giá trị enum đúng theo định dạng slash-lệnh', () => {
    expect(CommandType.PO).toBe('/po');
    expect(CommandType.ARCHITECT).toBe('/architect');
    expect(CommandType.SECURITY).toBe('/security');
    expect(CommandType.DEVOPS).toBe('/devops');
    expect(CommandType.DEV).toBe('/dev');
    expect(CommandType.TESTER).toBe('/tester');
    expect(CommandType.QA).toBe('/qa');
    expect(CommandType.AUTO).toBe('/auto');
    expect(CommandType.CHOOSE).toBe('/choose');
    expect(CommandType.COMBINE).toBe('/combine');
    expect(CommandType.NEW).toBe('/new');
    expect(CommandType.MERGE).toBe('/merge');
    expect(CommandType.HELP).toBe('/help');
  });

  it('ALL_COMMAND_TYPES chứa toàn bộ giá trị enum', () => {
    expect(ALL_COMMAND_TYPES).toHaveLength(13);
    expect(ALL_COMMAND_TYPES).toContain(CommandType.PO);
    expect(ALL_COMMAND_TYPES).toContain(CommandType.HELP);
  });

  it('VALID_COMMANDS là danh sách chuỗi lệnh', () => {
    expect(VALID_COMMANDS).toHaveLength(13);
    expect(VALID_COMMANDS).toContain('/po');
    expect(VALID_COMMANDS).toContain('/help');
    VALID_COMMANDS.forEach((cmd) => {
      expect(typeof cmd).toBe('string');
      expect(cmd.startsWith('/')).toBe(true);
    });
  });
});
