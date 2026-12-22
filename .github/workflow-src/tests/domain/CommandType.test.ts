import { describe, expect, it } from 'vitest';

import { CommandType } from '../../src/domain/CommandType';

describe('CommandType', () => {
  it('có đầy đủ các giá trị enum', () => {
    expect(CommandType.PO).toBe('/po');
    expect(CommandType.ARCHITECT).toBe('/architect');
    expect(CommandType.SECURITY).toBe('/security');
    expect(CommandType.DEVOPS).toBe('/devops');
    expect(CommandType.DEV).toBe('/dev');
    expect(CommandType.TESTER).toBe('/tester');
    expect(CommandType.QA).toBe('/qa');
    expect(CommandType.AUTO).toBe('/auto');
    expect(CommandType.MERGE).toBe('/merge');
    expect(CommandType.HELP).toBe('/help');
  });

  it('không có giá trị trùng lặp', () => {
    const values = Object.values(CommandType);
    expect(new Set(values).size).toBe(values.length);
  });
});
