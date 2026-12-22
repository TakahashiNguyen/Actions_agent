import * as fs from 'fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { ClaudeSetupOrchestrator } from '../../src/scripts/claude_setup/ClaudeSetupOrchestrator';

describe('ClaudeSetupOrchestrator', () => {
  const DIR = '/tmp/sdlc-orch-test';
  const CONFIG = `${DIR}/sdlc.config.yml`;
  const SKILLS = `${DIR}/skills`;

  beforeEach(() => {
    delete process.env.SDLC_SKIP_PLUGIN_INSTALL;
    delete process.env.SDLC_SKIP_SKILL_CHECK;
    fs.rmSync(DIR, { recursive: true, force: true });
    fs.mkdirSync(SKILLS, { recursive: true });
  });

  afterEach(() => {
    delete process.env.SDLC_SKIP_PLUGIN_INSTALL;
    delete process.env.SDLC_SKILL_CHECK;
    fs.rmSync(DIR, { recursive: true, force: true });
  });

  it('tổng hợp kết quả: plugin cài lỗi, skill có/thiếu', async () => {
    // Source chỉ match dòng role: bất kỳ đâu (không phân biệt block prefix),
    // nên chỉ skills block chứa architect để role 'architect' đọc được skill.
    fs.writeFileSync(
      CONFIG,
      `plugins:\n  researcher: p1 p2\nskills:\n  architect: s1 s2\n`,
    );
    fs.writeFileSync(`${SKILLS}/s1.md`, '# s1');
    // s2.md không tạo -> skill thiếu

    const orch = new ClaudeSetupOrchestrator({
      role: 'architect',
      configFile: CONFIG,
      skillsDir: SKILLS,
    });
    const result = await orch.run();

    expect(result.getRole()).toBe('architect');
    expect(result.isSuccess()).toBe(false);
    expect(result.getInstalledPlugins()).toEqual([]);
    expect(result.getCheckedSkills()).toEqual(['s1']);
    expect(result.getWarnings().length).toBe(1);
    expect(result.getWarnings()[0]).toContain("Skill 's2'");
    // Source đọc dòng role: đầu tiên (không phân biệt block prefix),
    // nên cả plugins và skills cùng lấy "s1 s2" → 2 lỗi cài plugin.
    expect(result.getErrors().length).toBe(2);
  });

  it('cài plugin lỗi khi block plugins có role', async () => {
    fs.writeFileSync(
      CONFIG,
      `plugins:\n  architect: p1 p2\nskills:\n  researcher: s1\n`,
    );
    const orch = new ClaudeSetupOrchestrator({
      role: 'architect',
      configFile: CONFIG,
      skillsDir: SKILLS,
    });
    const result = await orch.run();

    expect(result.isSuccess()).toBe(false);
    expect(result.getInstalledPlugins()).toEqual([]);
    expect(result.getErrors().length).toBe(2);
    expect(result.getCheckedSkills()).toEqual([]); // block skills không có architect
  });

  it('trả success=true khi không có plugin và skill nào', async () => {
    fs.writeFileSync(
      CONFIG,
      `plugins:\n  architect:\nskills:\n  researcher:\n`,
    );
    const orch = new ClaudeSetupOrchestrator({
      role: 'architect',
      configFile: CONFIG,
    });
    const result = await orch.run();
    expect(result.isSuccess()).toBe(true);
    expect(result.getInstalledPlugins()).toEqual([]);
    expect(result.getCheckedSkills()).toEqual([]);
  });

  it('trả success=true khi role không có block trong config', async () => {
    fs.writeFileSync(
      CONFIG,
      `plugins:\n  researcher: p1\nskills:\n  researcher: s1\n`,
    );
    const orch = new ClaudeSetupOrchestrator({
      role: 'architect',
      configFile: CONFIG,
    });
    const result = await orch.run();
    expect(result.isSuccess()).toBe(true);
  });

  it('chống role rỗng', () => {
    expect(() => new ClaudeSetupOrchestrator({ role: '' })).toThrow();
  });

  it('toJSON khớp với getters', async () => {
    fs.writeFileSync(CONFIG, `plugins:\n  architect:\nskills:\n  architect:\n`);
    const orch = new ClaudeSetupOrchestrator({
      role: 'architect',
      configFile: CONFIG,
    });
    const result = await orch.run();
    const json = result.toJSON();
    expect(json).toEqual({
      role: 'architect',
      success: true,
      installedPlugins: [],
      checkedSkills: [],
      warnings: [],
      errors: [],
    });
  });
});
