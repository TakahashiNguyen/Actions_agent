import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ContextLoader } from '../../src/scripts/claude_invoke/ContextLoader';

const ROLES_DIR = path.resolve(process.cwd(), '.github/workflows/config/roles');
const SKILLS_DIR = path.resolve(process.cwd(), '.github/workflows/skills');

const config = {
  defaultModel: 'claude-sonnet-4-20250514',
  modelsOverride: {},
  maxTurns: 40,
  timeoutMinutes: 30,
  skills: { dev: ['sdlc-conventions'] },
  plugins: { dev: ['skill@demo'] },
};

let existsSyncMock: ReturnType<typeof vi.fn>;
let readFileSyncMock: ReturnType<typeof vi.fn>;

vi.mock('fs', () => ({
  existsSync: (...args: unknown[]) => existsSyncMock(...args),
  readFileSync: (...args: unknown[]) => readFileSyncMock(...args),
}));

const { ContextLoader } = await vi.importActual<ContextLoader>(
  '../../src/scripts/claude_invoke/ContextLoader',
);

describe('ContextLoader (stub fs, không đọc file thật)', () => {
  beforeEach(() => {
    existsSyncMock = vi.fn(() => false);
    readFileSyncMock = vi.fn(() => {
      throw new Error('unexpected read');
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('trả về context rỗng và skills/plugins rỗng khi không có file role/skill', () => {
    const result = ContextLoader.loadContext('dev', config);

    expect(result.role).toBe('dev');
    expect(result.context).toBe('');
    expect(result.skills).toEqual([]);
    expect(result.plugins).toEqual(['skill@demo']);
  });

  it('nạp role prompt khi file role tồn tại', () => {
    existsSyncMock.mockImplementation(
      (p: string) => p === path.join(ROLES_DIR, 'dev.md'),
    );
    readFileSyncMock.mockImplementation((p: string) => {
      if (p === path.join(ROLES_DIR, 'dev.md')) return 'role prompt dev';
      throw new Error('unexpected read: ' + p);
    });

    const result = ContextLoader.loadContext('dev', config);

    expect(result.context).toContain('--- PROMPT ROLE: dev ---');
    expect(result.context).toContain('role prompt dev');
  });

  it('nạp skill theo danh sách config và trả tên skill đã nạp', () => {
    existsSyncMock.mockImplementation(
      (p: string) => p === path.join(SKILLS_DIR, 'sdlc-conventions.md'),
    );
    readFileSyncMock.mockImplementation((p: string) => {
      if (p === path.join(SKILLS_DIR, 'sdlc-conventions.md'))
        return 'content skill';
      throw new Error('unexpected read: ' + p);
    });

    const result = ContextLoader.loadContext('dev', config);

    expect(result.context).toContain('--- SKILL: sdlc-conventions ---');
    expect(result.context).toContain('content skill');
    expect(result.skills).toEqual(['sdlc-conventions']);
  });

  it('bỏ qua skill khi file skill không tồn tại', () => {
    const result = ContextLoader.loadContext('dev', {
      ...config,
      skills: { dev: ['missing-skill'] },
    });

    expect(result.skills).toEqual([]);
    expect(result.context).not.toContain('--- SKILL: missing-skill ---');
  });

  it('nạp role, skill tồn tại và plugins cùng lúc (cả hai vòng lặp chạy)', () => {
    existsSyncMock.mockImplementation(
      (p: string) =>
        p === path.join(ROLES_DIR, 'dev.md') ||
        p === path.join(SKILLS_DIR, 'sdlc-conventions.md'),
    );
    readFileSyncMock.mockImplementation((p: string) => {
      if (p === path.join(ROLES_DIR, 'dev.md')) return 'role prompt dev';
      if (p === path.join(SKILLS_DIR, 'sdlc-conventions.md'))
        return 'content skill';
      throw new Error('unexpected read: ' + p);
    });

    const result = ContextLoader.loadContext('dev', {
      ...config,
      skills: { dev: ['sdlc-conventions'] },
      plugins: { dev: ['skill@demo', 'plugin@x'] },
    });

    expect(result.context).toContain('--- PROMPT ROLE: dev ---');
    expect(result.context).toContain('--- SKILL: sdlc-conventions ---');
    expect(result.skills).toEqual(['sdlc-conventions']);
    expect(result.plugins).toEqual(['skill@demo', 'plugin@x']);
  });

  it('role không có skill và không có plugin → skills/plugins rỗng (nhánh else)', () => {
    existsSyncMock.mockImplementation(
      (p: string) => p === path.join(ROLES_DIR, 'admin.md'),
    );
    readFileSyncMock.mockImplementation((p: string) => {
      if (p === path.join(ROLES_DIR, 'admin.md')) return 'role prompt admin';
      throw new Error('unexpected read: ' + p);
    });

    const result = ContextLoader.loadContext('admin', {
      ...config,
      skills: {},
      plugins: {},
    });

    expect(result.context).toContain('--- PROMPT ROLE: admin ---');
    expect(result.skills).toEqual([]);
    expect(result.plugins).toEqual([]);
  });
});
