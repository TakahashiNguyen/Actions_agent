import { describe, expect, it } from 'vitest';

import { StateMarkerParser } from '../../src/scripts/state/StateMarkerParser';

describe('StateMarkerParser', () => {
  const parser = new StateMarkerParser();

  describe('extractJson', () => {
    it('trích xuất JSON khi có marker trên một dòng', () => {
      const body = 'some text\n<!-- sdlc-state:{"version":1}-->\nmore';
      expect(parser.extractJson(body)).toBe('{"version":1}');
    });

    it('trả null khi không có marker', () => {
      expect(parser.extractJson('không có gì cả')).toBeNull();
    });

    it('trả null khi có prefix nhưng thiếu suffix', () => {
      expect(parser.extractJson('<!-- sdlc-state:{"version":1}')).toBeNull();
    });

    it('lấy marker đầu tiên khi có nhiều marker', () => {
      const body =
        '<!-- sdlc-state:{"version":1}-->\n<!-- sdlc-state:{"version":2}-->';
      expect(parser.extractJson(body)).toBe('{"version":1}');
    });

    it('trích xuất khi marker nằm giữa dòng', () => {
      const body = 'x <!-- sdlc-state:{"a":1}--> y';
      expect(parser.extractJson(body)).toBe('{"a":1}');
    });
  });

  describe('swapMarker', () => {
    it('thay thế marker bằng json mới', () => {
      const body = 'a\n<!-- sdlc-state:{"old":1}-->\nb';
      const result = parser.swapMarker(body, '{"new":2}');
      expect(result).toBe('a\n<!-- sdlc-state:{"new":2}-->\nb');
    });

    it('ném lỗi khi không có marker', () => {
      expect(() => parser.swapMarker('không có marker', '{"x":1}')).toThrow(
        'state comment không còn marker',
      );
    });
  });
});
