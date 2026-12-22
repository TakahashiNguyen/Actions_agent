import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ModelResolver } from '../../src/scripts/claude_invoke/ModelResolver';

describe('ModelResolver.resolveModel', () => {
  beforeEach(() => {
    for (const key of [
      'ANTHROPIC_DEFAULT_OPUS_MODEL',
      'ANTHROPIC_DEFAULT_SONNET_MODEL',
      'ANTHROPIC_DEFAULT_HAIKU_MODEL',
      'ANTHROPIC_MODEL',
    ]) {
      delete process.env[key];
    }
  });

  afterEach(() => {
    for (const key of [
      'ANTHROPIC_DEFAULT_OPUS_MODEL',
      'ANTHROPIC_DEFAULT_SONNET_MODEL',
      'ANTHROPIC_DEFAULT_HAIKU_MODEL',
      'ANTHROPIC_MODEL',
    ]) {
      delete process.env[key];
    }
  });

  it('roleOverride winning (config cụ thể)', () => {
    expect(ModelResolver.resolveModel(null, 'sonnet')).toBe('sonnet');
  });

  it('roleOverride "auto" được bỏ qua, đọc env', () => {
    process.env.ANTHROPIC_DEFAULT_SONNET_MODEL = 'claude-3-sonnet';
    expect(ModelResolver.resolveModel(null, 'auto')).toBe('claude-3-sonnet');
  });

  it('null roleOverride + null configModel → trả null', () => {
    expect(ModelResolver.resolveModel(null, null)).toBeNull();
  });

  it('đọc ANTHROPIC_DEFAULT_OPUS_MODEL', () => {
    process.env.ANTHROPIC_DEFAULT_OPUS_MODEL = 'claude-opus-4';
    expect(ModelResolver.resolveModel(null, null)).toBe('claude-opus-4');
  });

  it('đọc ANTHROPIC_DEFAULT_SONNET_MODEL', () => {
    process.env.ANTHROPIC_DEFAULT_SONNET_MODEL = 'claude-sonnet-4';
    expect(ModelResolver.resolveModel(null, null)).toBe('claude-sonnet-4');
  });

  it('đọc ANTHROPIC_DEFAULT_HAIKU_MODEL', () => {
    process.env.ANTHROPIC_DEFAULT_HAIKU_MODEL = 'claude-haiku-3';
    expect(ModelResolver.resolveModel(null, null)).toBe('claude-haiku-3');
  });

  it('đọc ANTHROPIC_MODEL (fallback chung)', () => {
    process.env.ANTHROPIC_MODEL = 'claude-default';
    expect(ModelResolver.resolveModel(null, null)).toBe('claude-default');
  });

  it('ưu tiên env theo thứ tự mảng (opus trước sonnet)', () => {
    process.env.ANTHROPIC_DEFAULT_OPUS_MODEL = 'opus-x';
    process.env.ANTHROPIC_DEFAULT_SONNET_MODEL = 'sonnet-x';
    expect(ModelResolver.resolveModel(null, null)).toBe('opus-x');
  });

  it('bỏ qua env bằng "auto" hoặc rỗng, lấy env tiếp theo', () => {
    process.env.ANTHROPIC_DEFAULT_OPUS_MODEL = 'auto';
    process.env.ANTHROPIC_DEFAULT_SONNET_MODEL = 'claude-sonnet';
    expect(ModelResolver.resolveModel(null, null)).toBe('claude-sonnet');
  });

  it('bỏ qua env trắng (whitespace)', () => {
    process.env.ANTHROPIC_DEFAULT_OPUS_MODEL = '   ';
    process.env.ANTHROPIC_DEFAULT_SONNET_MODEL = 'claude-sonnet';
    expect(ModelResolver.resolveModel(null, null)).toBe('claude-sonnet');
  });

  it('loại dấu ngoặc kép quanh giá trị env', () => {
    process.env.ANTHROPIC_MODEL = '"claude-quoted"';
    expect(ModelResolver.resolveModel(null, null)).toBe('claude-quoted');
  });

  it('roleOverride có độ dài > 0 thì làm trống (falsy) được coi như không có override', () => {
    expect(ModelResolver.resolveModel(null, '')).toBeNull();
  });
});
