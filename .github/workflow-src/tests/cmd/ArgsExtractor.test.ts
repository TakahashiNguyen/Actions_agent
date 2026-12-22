import { describe, it, expect } from 'vitest';
import { ArgsExtractor } from '../../src/scripts/cmd/ArgsExtractor';

describe('ArgsExtractor', () => {
  const extractor = new ArgsExtractor({ cmd: 'pr', args: ['123', 'ghi_danh'] });

  it('chooseArgs ghép các token sau lệnh bằng khoảng trắng', () => {
    expect(extractor.chooseArgs()).toBe('123 ghi_danh');
  });

  it('combineArgs có kết quả giống chooseArgs', () => {
    expect(extractor.combineArgs()).toBe('123 ghi_danh');
  });

  it('trả chuỗi rỗng khi không có args', () => {
    const empty = new ArgsExtractor({ cmd: 'pr', args: [] });
    expect(empty.chooseArgs()).toBe('');
    expect(empty.combineArgs()).toBe('');
  });

  it('ném lỗi khi cmd rỗng', () => {
    expect(() => new ArgsExtractor({ cmd: '', args: [] })).toThrow();
  });
});
