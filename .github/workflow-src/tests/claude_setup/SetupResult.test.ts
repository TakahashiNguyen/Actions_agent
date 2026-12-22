import { describe, expect, it } from 'vitest';

import {
  SetupResult,
  SetupResultSchema,
} from '../../src/scripts/claude_setup/SetupResult';

describe('SetupResult', () => {
  const base = {
    role: 'architect',
    success: true,
    installedPlugins: ['p1'],
    checkedSkills: ['s1'],
    warnings: [],
    errors: [],
  };

  describe('schema parse', () => {
    it('chấp nhận dữ liệu hợp lệ', () => {
      const r = new SetupResult(base);
      expect(r.getRole()).toBe('architect');
      expect(r.isSuccess()).toBe(true);
    });

    it('chống role rỗng', () => {
      expect(() => SetupResultSchema.parse({ ...base, role: '' })).toThrow();
    });

    it('schema không enforce phần tử mảng không rỗng (hành vi của source)', () => {
      // SetupResultSchema chỉ dùng z.array(z.string()), cho phép phần tử rỗng.
      const parsed = SetupResultSchema.parse({
        ...base,
        installedPlugins: ['p1', ''],
      });
      expect(parsed.installedPlugins).toEqual(['p1', '']);
    });
  });

  describe('getters', () => {
    it('trả về các giá trị đã gán', () => {
      const r = new SetupResult(base);
      expect(r.getInstalledPlugins()).toEqual(['p1']);
      expect(r.getCheckedSkills()).toEqual(['s1']);
      expect(r.getWarnings()).toEqual([]);
      expect(r.getErrors()).toEqual([]);
    });
  });

  describe('toJSON', () => {
    it('trả về bản ghi khớp schema', () => {
      const r = new SetupResult({
        ...base,
        success: false,
        errors: ['err'],
      });
      expect(r.toJSON()).toEqual({
        role: 'architect',
        success: false,
        installedPlugins: ['p1'],
        checkedSkills: ['s1'],
        warnings: [],
        errors: ['err'],
      });
    });
  });
});
