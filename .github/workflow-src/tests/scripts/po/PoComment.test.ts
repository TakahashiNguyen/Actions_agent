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

describe('PoComment.poFeedbackText', () => {
  it('trích feedback sau /po nhiều dòng, dừng ở lệnh / khác', () => {
    const body = [
      '/po',
      'Thiếu: chế độ offline',
      '/security',
      'không tính',
    ].join('\n');
    expect(PoComment.poFeedbackText(body)).toBe('Thiếu: chế độ offline');
  });

  it('feedback một dòng ngay sau /po', () => {
    expect(PoComment.poFeedbackText('/po muốn thêm dark mode')).toBe(
      'muốn thêm dark mode',
    );
  });

  it('bỏ qua blockquote/fence trong feedback', () => {
    const body = '/po\n> bỏ qua\n```\ncode\n```\nthực tế';
    expect(PoComment.poFeedbackText(body)).toBe('thực tế');
  });

  it('không có /po -> rỗng', () => {
    expect(PoComment.poFeedbackText('văn bản')).toBe('');
    expect(PoComment.poFeedbackText('')).toBe('');
  });
});

describe('PoComment marker BLOCKER', () => {
  it('đọc marker count', () => {
    expect(
      PoComment.parseBlockerMarker('text <!-- po:open-blockers: 3 --> tail'),
    ).toEqual({ count: 3, malformed: false });
    expect(PoComment.parseBlockerMarker('<!--po:open-blockers:0-->')).toEqual({
      count: 0,
      malformed: false,
    });
  });

  it('fail-closed khi thiếu/sai format/trống', () => {
    expect(PoComment.parseBlockerMarker('không có marker')).toEqual({
      count: 0,
      malformed: true,
    });
    expect(PoComment.parseBlockerMarker('<!-- po:open-blockers: -->')).toEqual({
      count: 0,
      malformed: true,
    });
    expect(PoComment.parseBlockerMarker('')).toEqual({
      count: 0,
      malformed: true,
    });
    expect(PoComment.parseBlockerMarker(null)).toEqual({
      count: 0,
      malformed: true,
    });
  });

  it('liệt kê dòng BLOCKER mở (không lấy marker HTML)', () => {
    const lines = PoComment.openBlockerLines(
      '## BLOCKER 1: chưa rõ SLA\nok line\n<!-- po:open-blockers: 1 -->',
    );
    expect(lines).toEqual(['## BLOCKER 1: chưa rõ SLA']);
  });
});

describe('PoComment nhánh/docs', () => {
  it('contract branches và docs dir (Q1)', () => {
    expect(PoComment.integrationBranch(7)).toBe('issue-7/integration');
    expect(PoComment.workingBranch(7)).toBe('issue-7/po');
    expect(PoComment.docsDir(7)).toBe('docs/issues/issue-7/po');
  });
});
