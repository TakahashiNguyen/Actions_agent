import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { AuthHeaderBuilder } from '../../src/scripts/claude_invoke/AuthHeaderBuilder';

describe('AuthHeaderBuilder (pure, không gọi thật)', () => {
  beforeEach(() => {
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    delete process.env.ANTHROPIC_API_KEY;
  });

  afterEach(() => {
    delete process.env.ANTHROPIC_AUTH_TOKEN;
    delete process.env.ANTHROPIC_API_KEY;
  });

  it('trả về source "none" khi không có credential', () => {
    const result = AuthHeaderBuilder.build();
    expect(result.source).toBe('none');
    expect(result.authHeader).toBeNull();
  });

  it('Ưu tiên ANTHROPIC_AUTH_TOKEN và trả header Bearer', () => {
    process.env.ANTHROPIC_AUTH_TOKEN = 'tok-abc123';
    const result = AuthHeaderBuilder.build();
    expect(result.source).toBe('auth_token');
    expect(result.authHeader).toBe('Bearer tok-abc123');
  });

  it('fallback sang ANTHROPIC_API_KEY khi không có auth token', () => {
    process.env.ANTHROPIC_API_KEY = 'sk-def456';
    const result = AuthHeaderBuilder.build();
    expect(result.source).toBe('api_key');
    expect(result.authHeader).toBe('Bearer sk-def456');
  });

  it('loại khoảng trắng xung quanh token', () => {
    process.env.ANTHROPIC_AUTH_TOKEN = '  tok-spaces  ';
    const result = AuthHeaderBuilder.build();
    expect(result.authHeader).toBe('Bearer tok-spaces');
  });
});
