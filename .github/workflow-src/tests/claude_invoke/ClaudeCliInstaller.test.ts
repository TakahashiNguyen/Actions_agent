import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ClaudeCliInstaller } from '../../src/scripts/claude_invoke/ClaudeCliInstaller';

const ENV_KEYS = ['ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_API_KEY'];

function clearEnv() {
  for (const k of ENV_KEYS) delete process.env[k];
}

describe('ClaudeCliInstaller', () => {
  beforeEach(() => {
    clearEnv();
    vi.restoreAllMocks();
  });

  afterEach(() => {
    clearEnv();
    vi.restoreAllMocks();
  });

  describe('isClaudeAvailable', () => {
    it('trả true khi SDK @anthropic-ai/sdk có trong node_modules', () => {
      expect(ClaudeCliInstaller.isClaudeAvailable()).toBe(true);
    });
  });

  describe('hasAuth', () => {
    it('false khi không có credential nào', () => {
      expect((ClaudeCliInstaller as any).hasAuth()).toBe(false);
    });

    it('true khi có ANTHROPIC_AUTH_TOKEN', () => {
      process.env.ANTHROPIC_AUTH_TOKEN = 'tok-1';
      expect((ClaudeCliInstaller as any).hasAuth()).toBe(true);
    });

    it('true khi có ANTHROPIC_API_KEY', () => {
      process.env.ANTHROPIC_API_KEY = 'sk-1';
      expect((ClaudeCliInstaller as any).hasAuth()).toBe(true);
    });
  });

  describe('installViaNpm', () => {
    it('có SDK nhưng thiếu auth → lỗi thiếu token, chưa cài', async () => {
      clearEnv();
      const result = await ClaudeCliInstaller.installViaNpm();
      expect(result.installed).toBe(false);
      expect(result.alreadyExists).toBe(false);
      expect(result.error).toContain('ANTHROPIC_AUTH_TOKEN');
    });

    it('có SDK và có auth → installed=true', async () => {
      process.env.ANTHROPIC_AUTH_TOKEN = 'tok-1';
      const result = await ClaudeCliInstaller.installViaNpm();
      expect(result.installed).toBe(true);
      expect(result.alreadyExists).toBe(false);
      expect(result.error).toBeUndefined();
    });
  });

  describe('ensureAvailable', () => {
    it('đã có SDK và auth → alreadyExists=true, không cài lại', async () => {
      process.env.ANTHROPIC_AUTH_TOKEN = 'tok-1';
      const result = await ClaudeCliInstaller.ensureAvailable();
      expect(result.alreadyExists).toBe(true);
      expect(result.installed).toBe(false);
      expect(result.error).toBeUndefined();
    });

    it('có SDK nhưng thiếu auth → cài qua installViaNpm (lỗi thiếu token)', async () => {
      clearEnv();
      const result = await ClaudeCliInstaller.ensureAvailable();
      expect(result.installed).toBe(false);
      expect(result.error).toContain('ANTHROPIC_AUTH_TOKEN');
    });
  });
});

/*
shortcut: nhánh "không có SDK" (require.resolve ném lỗi) không thể覆盖
trong môi trường này vì @anthropic-ai/sdk đã được cài thực tế và
require.resolve là built-in không thể mock bằng vi.spyOn. Nhánh này
được bỏ qua; các nhánh còn lại (auth, install, ensureAvailable) đã cover.
*/
