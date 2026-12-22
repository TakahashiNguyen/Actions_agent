import { describe, expect, it } from 'vitest';

import { StateMarkerParser } from '../../src/scripts/state/StateMarkerParser';

describe('StateMarkerParser', () => {
  const parser = new StateMarkerParser();

  it('trích xuất JSON từ comment có marker', () => {
    const body = 'some text\n<!-- sdlc-state:{"version":1}-->\nmore';
    expect(parser.extractJson(body)).toBe('{"version":1}');
  });

  it('trả về null khi không có marker', () => {
    expect(parser.extractJson('plain text')).toBeNull();
  });

  it('thay thế marker bằng JSON mới', () => {
    const body = 'line1\n<!-- sdlc-state:old-->\nline3';
    const result = parser.swapMarker(body, 'new-json');
    expect(result).toBe('line1\n<!-- sdlc-state:new-json-->\nline3');
  });

  it('ném lỗi khi swap nhưng không có marker', () => {
    expect(() => parser.swapMarker('no marker', 'x')).toThrow();
  });

  it('extractJson handles marker at start of line', () => {
    const body = '<!-- sdlc-state:{"key":"value"}-->\nrest';
    expect(parser.extractJson(body)).toBe('{"key":"value"}');
  });

  it('extractJson handles marker at end of line', () => {
    const body = 'start\n<!-- sdlc-state:{"end":true}-->';
    expect(parser.extractJson(body)).toBe('{"end":true}');
  });

  it('extractJson returns null when suffix missing', () => {
    const body = '<!-- sdlc-state:{"incomplete"';
    expect(parser.extractJson(body)).toBeNull();
  });

  it('extractJson returns first marker when multiple exist', () => {
    const body =
      '<!-- sdlc-state:{"first":1}-->\n<!-- sdlc-state:{"second":2}-->';
    expect(parser.extractJson(body)).toBe('{"first":1}');
  });

  it('swapMarker replaces only first marker', () => {
    const body = '<!-- sdlc-state:first-->\n<!-- sdlc-state:second-->';
    const result = parser.swapMarker(body, 'replaced');
    expect(result).toBe(
      '<!-- sdlc-state:replaced-->\n<!-- sdlc-state:second-->',
    );
  });

  it('swapMarker replaces entire line containing marker', () => {
    const body = '  <!-- sdlc-state:old-->  ';
    const result = parser.swapMarker(body, 'new');
    // swapMarker replaces the whole line, not preserving whitespace
    expect(result).toBe('<!-- sdlc-state:new-->');
  });

  it('extractJson handles empty JSON', () => {
    const body = '<!-- sdlc-state:{}-->';
    expect(parser.extractJson(body)).toBe('{}');
  });

  it('swapMarker handles multiline body correctly', () => {
    const body = 'line1\nline2\n<!-- sdlc-state:old-->\nline4';
    const result = parser.swapMarker(body, 'new');
    expect(result).toBe('line1\nline2\n<!-- sdlc-state:new-->\nline4');
  });
});
