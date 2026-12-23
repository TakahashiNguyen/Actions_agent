import { describe, expect, it } from 'vitest';

import { PoComment } from '../../../src/scripts/po/PoComment';

describe('PoComment branches (Q1–Q4 coverage)', () => {
  describe('commandEligibleLines', () => {
    it('toggles fence off when ``` encountered (binary-expr true branch)', () => {
      const result = PoComment.commandEligibleLines('```\n/po\n```\ntail');
      expect(result).toEqual(['tail']);
    });

    it('skips lines inside fence after toggle', () => {
      const result = PoComment.commandEligibleLines(
        '```\n/po\ncode\n```\n/po accept',
      );
      expect(result).toEqual(['/po accept']);
    });

    it('skips blockquote lines', () => {
      const result = PoComment.commandEligibleLines('> /po\n/po accept');
      expect(result).toEqual(['/po accept']);
    });

    it('includes normal lines when no fence or blockquote', () => {
      const result = PoComment.commandEligibleLines('/po fix bug');
      expect(result).toEqual(['/po fix bug']);
    });

    it('handles null/undefined body gracefully', () => {
      // (body ?? '').split('\n') on null/undefined gives [''], so result is ['']
      const result = PoComment.commandEligibleLines(null);
      expect(result).toEqual(['']);
      const result2 = PoComment.commandEligibleLines(undefined);
      expect(result2).toEqual(['']);
    });
  });

  describe('poFeedbackText', () => {
    it('collects multi-line feedback and stops at next /command', () => {
      const body = [
        '/po',
        'Thiếu: chế độ offline',
        '/security',
        'không tính',
      ].join('\n');
      expect(PoComment.poFeedbackText(body)).toBe('Thiếu: chế độ offline');
    });

    it('handles single-line feedback after /po', () => {
      expect(PoComment.poFeedbackText('/po muốn thêm dark mode')).toBe(
        'muốn thêm dark mode',
      );
    });

    it('skips blockquote and fence in feedback', () => {
      const body = '/po\n> bỏ qua\n```\ncode\n```\nthực tế';
      expect(PoComment.poFeedbackText(body)).toBe('thực tế');
    });

    it('returns empty string when no /po found', () => {
      expect(PoComment.poFeedbackText('văn bản')).toBe('');
      expect(PoComment.poFeedbackText('')).toBe('');
    });

    it('collects feedback after /po accept newline', () => {
      const body = '/po fix dark mode\n/other-command';
      expect(PoComment.poFeedbackText(body)).toBe('fix dark mode');
    });

    it('handles empty rest after /po', () => {
      expect(PoComment.poFeedbackText('/po  ')).toBe('');
    });
  });

  describe('parseBlockerMarker and openBlockerLines', () => {
    it('handles null content -> malformed', () => {
      expect(PoComment.parseBlockerMarker(null)).toEqual({
        count: 0,
        malformed: true,
      });
    });

    it('handles empty string content -> malformed', () => {
      expect(PoComment.parseBlockerMarker('')).toEqual({
        count: 0,
        malformed: true,
      });
    });

    it('parses valid marker with count', () => {
      expect(
        PoComment.parseBlockerMarker('text <!-- po:open-blockers: 3 --> tail'),
      ).toEqual({
        count: 3,
        malformed: false,
      });
    });

    it('fails on missing marker', () => {
      expect(PoComment.parseBlockerMarker('không có marker')).toEqual({
        count: 0,
        malformed: true,
      });
    });

    it('fails on empty marker format', () => {
      expect(
        PoComment.parseBlockerMarker('<!-- po:open-blockers: -->'),
      ).toEqual({
        count: 0,
        malformed: true,
      });
    });

    it('openBlockerLines with null content returns empty array', () => {
      expect(PoComment.openBlockerLines(null)).toEqual([]);
    });

    it('openBlockerLines finds blocker lines', () => {
      const lines = PoComment.openBlockerLines(
        '## BLOCKER 1: chưa rõ SLA\nok line\n<!-- po:open-blockers: 1 -->',
      );
      expect(lines).toEqual(['## BLOCKER 1: chưa rõ SLA']);
    });

    it('openBlockerLines excludes marker HTML comments', () => {
      const lines = PoComment.openBlockerLines(
        '<!-- po:open-blockers: 1 -->\n## BLOCKER 2: cần info\n',
      );
      expect(lines).toEqual(['## BLOCKER 2: cần info']);
    });

    it('openBlockerLines with empty string content', () => {
      expect(PoComment.openBlockerLines('')).toEqual([]);
    });
  });
});
