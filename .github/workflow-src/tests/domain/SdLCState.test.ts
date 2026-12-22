import { describe, expect, it } from 'vitest';

import type { SdLCStateProps } from '../../src/domain/SdLCState';
import { SdLCState, SdLCStateSchema } from '../../src/domain/SdLCState';
import { Solution } from '../../src/domain/Solution';

describe('SdLCState', () => {
  const baseProps: SdLCStateProps = {
    version: 1,
    issue: 42,
    phase: 'intake',
    autoStep: 0,
    solutions: [],
    remediation: {},
    updatedAt: '2026-01-01T00:00:00Z',
    updatedBy: 'bot',
  };

  it('parse thành công với đầu vào hợp lệ', () => {
    const parsed = SdLCStateSchema.parse(baseProps);
    expect(parsed.version).toBe(1);
    expect(parsed.issue).toBe(42);
    expect(parsed.phase).toBe('intake');
  });

  it('ném lỗi khi version không phải int dương', () => {
    expect(() => SdLCStateSchema.parse({ ...baseProps, version: 0 })).toThrow();
  });

  it('ném lỗi khi updatedAt không phải datetime ISO', () => {
    expect(() =>
      SdLCStateSchema.parse({ ...baseProps, updatedAt: 'not-a-date' }),
    ).toThrow();
  });

  it('ném lỗi khi updatedBy rỗng', () => {
    expect(() =>
      SdLCStateSchema.parse({ ...baseProps, updatedBy: '' }),
    ).toThrow();
  });

  it('ném lỗi khi phase không hợp lệ', () => {
    expect(() =>
      SdLCStateSchema.parse({ ...baseProps, phase: 'deploy' }),
    ).toThrow();
  });

  it('getter trả về đúng giá trị', () => {
    const sol = new Solution({
      id: 1,
      branch: 'main',
      status: 'open',
      gate: 'pending',
      rounds: 0,
    });
    const state = new SdLCState({
      ...baseProps,
      solutions: [sol],
      selected: 1,
      combinedPr: 5,
    });
    expect(state.getVersion()).toBe(1);
    expect(state.getIssue()).toBe(42);
    expect(state.getPhase()).toBe('intake');
    expect(state.getAutoStep()).toBe(0);
    expect(state.getSolutions()).toHaveLength(1);
    expect(state.getSelected()).toBe(1);
    expect(state.getCombinedPr()).toBe(5);
    expect(state.getRemediation()).toEqual({});
    expect(state.getUpdatedAt()).toBe('2026-01-01T00:00:00Z');
    expect(state.getUpdatedBy()).toBe('bot');
  });

  it('selected và combinedPr mặc định là null', () => {
    const state = new SdLCState(baseProps);
    expect(state.getSelected()).toBeNull();
    expect(state.getCombinedPr()).toBeNull();
  });

  it('toJSON trả về object chuẩn', () => {
    const state = new SdLCState(baseProps);
    const json = state.toJSON();
    expect(json.version).toBe(1);
    expect(json.solutions).toEqual([]);
    expect(json.selected).toBeNull();
    expect(json.combinedPr).toBeNull();
  });
});
