import { describe, expect, it } from 'vitest';

import { PoComment } from '../../../src/scripts/po/PoComment';

describe('PoComment.hasPoCommand', () => {
  it('phát hiện /po ở đầu dòng (không phân biệt hoa)', () => {
    expect(PoComment.hasPoCommand('/po')).toBe(true);
    expect(PoComment.hasPoCommand('/po cập nhật')).toBe(true);
    expect(PoComment.hasPoCommand('/PO mới')).toBe(true);
  });

  it('bỏ qua comment nằm trong code fence', () => {
    expect(PoComment.hasPoCommand('văn bản\n```\n/po\n```\ntail')).toBe(false);
    expect(PoComment.hasPoCommand('~~~/po~~~')).toBe(false);
    expect(PoComment.hasPoCommand('```js\n/po\n```\n/po ok')).toBe(true);
  });

  it('bỏ qua dòng nằm trong blockquote', () => {
    expect(PoComment.hasPoCommand('> /po')).toBe(false);
    expect(PoComment.hasPoCommand('> > /po')).toBe(false);
    expect(PoComment.hasPoCommand('/po')).toBe(true);
  });

  it('không khớp từ lệnh khác (/police)', () => {
    expect(PoComment.hasPoCommand('/police')).toBe(false);
  });
});

describe('PoComment.poAcceptRequested (Q4)', () => {
  it('khớp dòng standalone /po accept (case-insensitive, nhiều whitespace)', () => {
    expect(PoComment.poAcceptRequested('/po accept')).toBe(true);
    expect(PoComment.poAcceptRequested('  /po accept  ')).toBe(true);
    expect(PoComment.poAcceptRequested('/PO Accept')).toBe(true);
    expect(PoComment.poAcceptRequested('a\n/po accept\nb')).toBe(true);
  });

  it('không khớp mention giữa câu', () => {
    expect(PoComment.poAcceptRequested('gõ /po accept để chốt')).toBe(false);
    expect(PoComment.poAcceptRequested('/po accept một câu')).toBe(false);
  });

  it('không khớp trong blockquote hoặc code fence', () => {
    expect(PoComment.poAcceptRequested('> /po accept')).toBe(false);
    expect(PoComment.poAcceptRequested('```\n/po accept\n```')).toBe(false);
    expect(PoComment.poAcceptRequested('/po\n/po accept')).toBe(true);
  });

  it('bỏ qua /po accept có thêm tham số', () => {
    expect(PoComment.poAcceptRequested('/po accept now')).toBe(false);
  });
});


describe('PoComment nhánh/docs', () => {
  it('contract branches và docs dir (Q1)', () => {
    expect(PoComment.integrationBranch(7)).toBe('issue-7/integration');
    expect(PoComment.workingBranch(7)).toBe('issue-7/po');
    expect(PoComment.docsDir(7)).toBe('docs/issues/issue-7/po');
  });
});
