import { describe, expect, it } from 'vitest';

import { CommandArgumentExtractor } from '../../src/scripts/commands/CommandArgumentExtractor';

describe('CommandArgumentExtractor', () => {
  const extractor = new CommandArgumentExtractor();

  it('trích xuất argument sau lệnh trên cùng dòng', () => {
    expect(extractor.extractArgument('/po làm rõ yêu cầu', '/po')).toBe(
      'làm rõ yêu cầu',
    );
  });

  it('trả chuỗi rỗng khi không có argument', () => {
    expect(extractor.extractArgument('/help', '/help')).toBe('');
  });

  it('bỏ qua dòng không bắt đầu bằng lệnh', () => {
    const body = 'chào bạn\n/po làm rõ\ncòn gì không';
    expect(extractor.extractArgument(body, '/po')).toBe('làm rõ');
  });

  it('trả chuỗi rỗng khi lệnh không xuất hiện', () => {
    expect(extractor.extractArgument('/help', '/po')).toBe('');
  });

  it('khớp prefix /po trong /potato (hành vi hiện tại startsWith)', () => {
    expect(extractor.extractArgument('/potato', '/po')).toBe('tato');
  });
});
