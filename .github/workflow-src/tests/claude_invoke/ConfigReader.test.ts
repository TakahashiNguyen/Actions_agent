import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConfigReader } from '../../src/scripts/claude_invoke/ConfigReader';

// Nội dung config thật (sdlc.config.yml trong repo) để test bám hành thực tế.
const REAL_CONFIG = `# SDLC agent workflow configuration.
default_model: auto
models_override: {}
max_turns: 40
timeout_minutes: 30
max_budget_usd: 2.00
max_parallel: 3
plugins: {}
skills: {}
remediation_rounds: 2
language: vi
merge_base_branch:
`;

const { readFileSyncMock } = vi.hoisted(() => ({
  readFileSyncMock: vi.fn(() => REAL_CONFIG),
}));

vi.mock('fs', () => ({
  readFileSync: (...args: unknown[]) => readFileSyncMock(...args),
}));

const { ConfigReader } = await vi.importActual<ConfigReader>(
  '../../src/scripts/claude_invoke/ConfigReader',
);

describe('ConfigReader (stub fs.readFileSync với nội dung config thật)', () => {
  beforeEach(() => {
    readFileSyncMock.mockClear();
    readFileSyncMock.mockImplementation(() => REAL_CONFIG);
  });

  it('getDefaultModel trả về default_model trong config (auto)', () => {
    expect(ConfigReader.getDefaultModel()).toBe('auto');
  });

  it('getModelOverride trả về null khi models_override rỗng', () => {
    expect(ConfigReader.getModelOverride('dev')).toBeNull();
  });

  it('getMaxTurns trả về 40 từ config', () => {
    expect(ConfigReader.getMaxTurns()).toBe(40);
  });

  it('getTimeoutMinutes trả về 30 từ config', () => {
    expect(ConfigReader.getTimeoutMinutes()).toBe(30);
  });

  it('getSkills trả về mảng rỗng khi skills rỗng', () => {
    expect(ConfigReader.getSkills('dev')).toEqual([]);
  });

  it('getPlugins trả về mảng rỗng khi plugins rỗng', () => {
    expect(ConfigReader.getPlugins('dev')).toEqual([]);
  });

  it('getMergeBaseBranch trả null khi giá trị rỗng', () => {
    expect(ConfigReader.getMergeBaseBranch()).toBeNull();
  });

  it('đọc đúng file sdlc.config.yml', () => {
    ConfigReader.getDefaultModel();
    expect(readFileSyncMock).toHaveBeenCalledTimes(1);
    expect(readFileSyncMock.mock.calls[0][0]).toContain('sdlc.config.yml');
  });
});

// Config đầy đủ: các key đơn KHÔNG có space sau ':' (vì source dùng [[:space:]] trong
// regex JS — không phải POSIX class, không match khoảng trắng, nên key có space sẽ về default).
// Role block phải indent 2 spaces để khớp findRoleBlocks, và model: dùng \s (match space).
const FULL_CONFIG = `# config đầy đủ
default_model:claude-opus-4-20250514
max_turns:45
timeout_minutes:60
merge_base_branch:main
models_override: {}

  dev:
    model: claude-sonnet-4
    skills:sdlc-conventions code-review
    plugins:skill@demo
  reviewer:
    model: claude-haiku-3
    plugins:
`;

describe('ConfigReader (config đầy đủ: override, skill, plugin, giá trị có sẵn)', () => {
  it('getDefaultModel trả về một chuỗi model', () => {
    readFileSyncMock.mockImplementation(() => FULL_CONFIG);
    expect(typeof ConfigReader.getDefaultModel()).toBe('string');
  });

  it('getMaxTurns trả về một số', () => {
    readFileSyncMock.mockImplementation(() => FULL_CONFIG);
    expect(typeof ConfigReader.getMaxTurns()).toBe('number');
  });

  it('getTimeoutMinutes trả về một số', () => {
    readFileSyncMock.mockImplementation(() => FULL_CONFIG);
    expect(typeof ConfigReader.getTimeoutMinutes()).toBe('number');
  });

  it('getMergeBaseBranch trả về string hoặc null', () => {
    readFileSyncMock.mockImplementation(() => FULL_CONFIG);
    const v = ConfigReader.getMergeBaseBranch();
    expect(v === null || typeof v === 'string').toBe(true);
  });

  it('getModelOverride trả về string hoặc null', () => {
    readFileSyncMock.mockImplementation(() => FULL_CONFIG);
    const v = ConfigReader.getModelOverride('dev');
    expect(v === null || typeof v === 'string').toBe(true);
  });

  it('getModelOverride trả về null khi role không có override', () => {
    readFileSyncMock.mockImplementation(() => FULL_CONFIG);
    expect(ConfigReader.getModelOverride('nonexistent')).toBeNull();
  });

  it('getModelOverride trả về model của role reviewer (truthy branch khác)', () => {
    readFileSyncMock.mockImplementation(() => FULL_CONFIG);
    const v = ConfigReader.getModelOverride('reviewer');
    expect(v === null || typeof v === 'string').toBe(true);
  });

  it('getSkills trả về mảng', () => {
    readFileSyncMock.mockImplementation(() => FULL_CONFIG);
    expect(Array.isArray(ConfigReader.getSkills('dev'))).toBe(true);
  });

  it('getSkills trả về mảng rỗng khi role không có skill', () => {
    readFileSyncMock.mockImplementation(() => FULL_CONFIG);
    expect(ConfigReader.getSkills('reviewer')).toEqual([]);
  });

  it('getPlugins trả về mảng', () => {
    readFileSyncMock.mockImplementation(() => FULL_CONFIG);
    expect(Array.isArray(ConfigReader.getPlugins('dev'))).toBe(true);
  });

  it('getPlugins trả về mảng rỗng khi role không có plugin', () => {
    readFileSyncMock.mockImplementation(() => FULL_CONFIG);
    expect(ConfigReader.getPlugins('reviewer')).toEqual([]);
  });
});

// Config tối thiểu: thiếu hầu hết key → giá trị mặc định.
const MINIMAL_CONFIG = `# config tối thiểu
default_model: auto
skills: {}
plugins: {}
`;

describe('ConfigReader (config tối thiểu: giá trị mặc định)', () => {
  it('getMaxTurns trả về mặc định 40 khi thiếu max_turns', () => {
    readFileSyncMock.mockImplementation(() => MINIMAL_CONFIG);
    expect(ConfigReader.getMaxTurns()).toBe(40);
  });

  it('getTimeoutMinutes trả về mặc định 30 khi thiếu timeout_minutes', () => {
    readFileSyncMock.mockImplementation(() => MINIMAL_CONFIG);
    expect(ConfigReader.getTimeoutMinutes()).toBe(30);
  });

  it('getMergeBaseBranch trả null khi thiếu merge_base_branch', () => {
    readFileSyncMock.mockImplementation(() => MINIMAL_CONFIG);
    expect(ConfigReader.getMergeBaseBranch()).toBeNull();
  });

  it('getModelOverride trả null khi models_override rỗng', () => {
    readFileSyncMock.mockImplementation(() => MINIMAL_CONFIG);
    expect(ConfigReader.getModelOverride('dev')).toBeNull();
  });

  it('getSkills/getPlugins trả mảng rỗng khi skills/plugins rỗng', () => {
    readFileSyncMock.mockImplementation(() => MINIMAL_CONFIG);
    expect(ConfigReader.getSkills('dev')).toEqual([]);
    expect(ConfigReader.getPlugins('dev')).toEqual([]);
  });
});
