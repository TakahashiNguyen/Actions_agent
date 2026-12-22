import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { ConfigReader } from '../../src/scripts/claude_invoke/ConfigReader';

// Nội dung config thật (sdlc.config.yml trong repo) để test bám hành vi
// thực tế: mock fs.readFileSync trả đúng nội dung này, không đọc file thật.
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

  it('getSkills trả về mảng rỗng khi skills rỗng', () => {
    expect(ConfigReader.getSkills('dev')).toEqual([]);
  });

  it('getPlugins trả về mảng rỗng khi plugins rỗng', () => {
    expect(ConfigReader.getPlugins('dev')).toEqual([]);
  });

  it('đọc đúng file sdlc.config.yml', () => {
    ConfigReader.getDefaultModel();
    expect(readFileSyncMock).toHaveBeenCalledTimes(1);
    expect(readFileSyncMock.mock.calls[0][0]).toContain('sdlc.config.yml');
  });
});
