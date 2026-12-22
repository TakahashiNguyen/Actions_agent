import { beforeEach, describe, expect, it, vi } from 'vitest';

import { ClaudeSetupOrchestrator } from '../../src/scripts/claude_setup/ClaudeSetupOrchestrator';
import { ConfigBlockReader } from '../../src/scripts/claude_setup/ConfigBlockReader';
import { PluginInstaller } from '../../src/scripts/claude_setup/PluginInstaller';
import { SkillChecker } from '../../src/scripts/claude_setup/SkillChecker';

const readerImpl = { readPlugins: vi.fn(), readSkills: vi.fn() };
const installerImpl = { install: vi.fn() };
const checkerImpl = { check: vi.fn() };

vi.mock('../../src/scripts/claude_setup/ConfigBlockReader', () => ({
  ConfigBlockReader: vi.fn().mockImplementation(function () {
    return readerImpl;
  }),
}));

vi.mock('../../src/scripts/claude_setup/PluginInstaller', () => ({
  PluginInstaller: vi.fn().mockImplementation(function () {
    return installerImpl;
  }),
}));

vi.mock('../../src/scripts/claude_setup/SkillChecker', () => ({
  SkillChecker: vi.fn().mockImplementation(function () {
    return checkerImpl;
  }),
}));

beforeEach(() => {
  readerImpl.readPlugins.mockReturnValue('');
  readerImpl.readSkills.mockReturnValue('');
  installerImpl.install.mockResolvedValue({ results: [], skipped: false });
  checkerImpl.check.mockReturnValue({ results: [], skipped: false });

  readerImpl.readPlugins.mockClear();
  readerImpl.readSkills.mockClear();
  installerImpl.install.mockClear();
  checkerImpl.check.mockClear();
});

describe('ClaudeSetupOrchestrator', () => {
  it('ném khi role rỗng', () => {
    expect(() => new ClaudeSetupOrchestrator({ role: '' })).toThrow();
  });

  it('không plugin và không skill → success=true, không gọi installer/checker', async () => {
    const orch = new ClaudeSetupOrchestrator({ role: 'architect' });
    const res = await orch.run();

    expect(res.isSuccess()).toBe(true);
    expect(res.getInstalledPlugins()).toEqual([]);
    expect(res.getCheckedSkills()).toEqual([]);
    expect(res.getWarnings()).toEqual([]);
    expect(res.getErrors()).toEqual([]);
    expect(readerImpl.readPlugins).toHaveBeenCalledWith('architect');
    expect(readerImpl.readSkills).toHaveBeenCalledWith('architect');
    expect(installerImpl.install).not.toHaveBeenCalled();
    expect(checkerImpl.check).not.toHaveBeenCalled();
  });

  it('plugin cài thành công → installedPlugins, success=true', async () => {
    readerImpl.readPlugins.mockReturnValue('p1 p2');
    installerImpl.install.mockResolvedValue({
      results: [
        { plugin: 'p1', success: true },
        { plugin: 'p2', success: true },
      ],
      skipped: false,
    });

    const orch = new ClaudeSetupOrchestrator({ role: 'architect' });
    const res = await orch.run();

    expect(res.isSuccess()).toBe(true);
    expect(res.getInstalledPlugins()).toEqual(['p1', 'p2']);
    expect(res.getErrors()).toEqual([]);
    expect(installerImpl.install).toHaveBeenCalledWith(
      ['p1', 'p2'],
      'architect',
    );
  });

  it('plugin cài có lỗi error → success=false, push errors, installedPlugins bỏ qua', async () => {
    readerImpl.readPlugins.mockReturnValue('p1');
    installerImpl.install.mockResolvedValue({
      results: [{ plugin: 'p1', success: false, error: 'boom' }],
      skipped: false,
    });

    const orch = new ClaudeSetupOrchestrator({ role: 'architect' });
    const res = await orch.run();

    expect(res.isSuccess()).toBe(false);
    expect(res.getErrors()).toEqual(['boom']);
    expect(res.getInstalledPlugins()).toEqual([]);
  });

  it('plugin success=true với error rỗng/undefined không push errors', async () => {
    readerImpl.readPlugins.mockReturnValue('p1');
    installerImpl.install.mockResolvedValue({
      results: [{ plugin: 'p1', success: true, error: undefined }],
      skipped: false,
    });

    const orch = new ClaudeSetupOrchestrator({ role: 'architect' });
    const res = await orch.run();

    expect(res.isSuccess()).toBe(true);
    expect(res.getInstalledPlugins()).toEqual(['p1']);
    expect(res.getErrors()).toEqual([]);
  });

  it('skill tồn tại → checkedSkills, success=true, không warning', async () => {
    readerImpl.readSkills.mockReturnValue('s1 s2');
    checkerImpl.check.mockReturnValue({
      results: [
        { skill: 's1', file: 'x/s1.md', exists: true },
        { skill: 's2', file: 'x/s2.md', exists: true },
      ],
      skipped: false,
    });

    const orch = new ClaudeSetupOrchestrator({
      role: 'architect',
      skillsDir: 'x',
    });
    const res = await orch.run();

    expect(res.isSuccess()).toBe(true);
    expect(res.getCheckedSkills()).toEqual(['s1', 's2']);
    expect(res.getWarnings()).toEqual([]);
    expect(checkerImpl.check).toHaveBeenCalledWith(['s1', 's2'], 'architect');
  });

  it('skill thiếu → warnings, success=false, checkedSkills bỏ qua', async () => {
    readerImpl.readSkills.mockReturnValue('s1');
    checkerImpl.check.mockReturnValue({
      results: [{ skill: 's1', file: 'x/s1.md', exists: false }],
      skipped: false,
    });

    const orch = new ClaudeSetupOrchestrator({
      role: 'architect',
      skillsDir: 'x',
    });
    const res = await orch.run();

    expect(res.isSuccess()).toBe(false);
    expect(res.getCheckedSkills()).toEqual([]);
    expect(res.getWarnings()).toHaveLength(1);
    expect(res.getWarnings()[0]).toContain("Skill 's1'");
  });

  it('kết hợp lỗi plugin và skill thiếu → success=false, cả errors và warnings', async () => {
    readerImpl.readPlugins.mockReturnValue('p1');
    readerImpl.readSkills.mockReturnValue('s1');
    installerImpl.install.mockResolvedValue({
      results: [{ plugin: 'p1', success: false, error: 'install fail' }],
      skipped: false,
    });
    checkerImpl.check.mockReturnValue({
      results: [{ skill: 's1', file: 'x/s1.md', exists: false }],
      skipped: false,
    });

    const orch = new ClaudeSetupOrchestrator({
      role: 'architect',
      skillsDir: 'x',
    });
    const res = await orch.run();

    expect(res.isSuccess()).toBe(false);
    expect(res.getErrors()).toEqual(['install fail']);
    expect(res.getWarnings()).toHaveLength(1);
  });

  it('toJSON khớp với getters', async () => {
    readerImpl.readPlugins.mockReturnValue('p1');
    installerImpl.install.mockResolvedValue({
      results: [{ plugin: 'p1', success: false, error: 'x' }],
      skipped: false,
    });

    const orch = new ClaudeSetupOrchestrator({ role: 'architect' });
    const res = await orch.run();
    const json = res.toJSON();

    expect(json).toEqual({
      role: 'architect',
      success: false,
      installedPlugins: [],
      checkedSkills: [],
      warnings: [],
      errors: ['x'],
    });
  });
});
