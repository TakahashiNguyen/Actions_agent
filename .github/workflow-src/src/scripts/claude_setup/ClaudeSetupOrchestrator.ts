import * as z from 'zod';

import type { AcceptCommandMap } from './AcceptCommandMap';
import { ConfigBlockReader } from './ConfigBlockReader';
import { PluginInstaller } from './PluginInstaller';
import { SetupResult } from './SetupResult';
import { SkillChecker } from './SkillChecker';

export interface ClaudeSetupOrchestratorProps {
  role: string;
  configFile?: string;
  skillsDir?: string;
  acceptCommandMap?: AcceptCommandMap;
}

/**
 * Facade thiết lập skill và plugin Claude Code cho một role SDLC:
 * đọc block cấu hình, cài plugin, kiểm tra skill, tổng hợp kết quả.
 */
export class ClaudeSetupOrchestrator {
  private readonly role: string;
  private readonly reader: ConfigBlockReader;
  private readonly installer: PluginInstaller;
  private readonly checker: SkillChecker;

  constructor(props: ClaudeSetupOrchestratorProps) {
    const parsed = z
      .object({
        role: z.string().min(1),
        configFile: z.string().optional(),
        skillsDir: z.string().optional(),
      })
      .parse(props);

    this.role = parsed.role;
    this.reader = new ConfigBlockReader({ configFile: parsed.configFile });
    this.installer = new PluginInstaller({
      acceptCommandMap: props.acceptCommandMap,
    });
    this.checker = new SkillChecker({ skillsDir: parsed.skillsDir });
  }

  /** Chạy thiết lập cho role (async do cài plugin qua Octokit/Node SDK) */
  async run(): Promise<SetupResult> {
    const warnings: string[] = [];
    const errors: string[] = [];
    let success = true;

    const plugins = this.reader
      .readPlugins(this.role)
      .split(/\s+/)
      .filter(Boolean);
    let installedPlugins: string[] = [];

    if (plugins.length > 0) {
      const installResult = await this.installer.install(plugins, this.role);
      installedPlugins = installResult.results
        .filter(r => r.success)
        .map(r => r.plugin);
      for (const r of installResult.results) {
        if (r.error !== undefined && r.error !== null && r.error !== '') {
          errors.push(r.error);
          success = false;
        }
      }
    }

    const skills = this.reader
      .readSkills(this.role)
      .split(/\s+/)
      .filter(Boolean);
    let checkedSkills: string[] = [];

    if (skills.length > 0) {
      const checkResult = this.checker.check(skills, this.role);
      checkedSkills = checkResult.results
        .filter(r => r.exists)
        .map(r => r.skill);
      for (const r of checkResult.results) {
        if (!r.exists) {
          warnings.push(
            `Skill '${r.skill}' không tìm thấy tại ${r.file} (bỏ qua)`,
          );
          success = false;
        }
      }
    }

    return new SetupResult({
      role: this.role,
      success,
      installedPlugins,
      checkedSkills,
      warnings,
      errors,
    });
  }
}
