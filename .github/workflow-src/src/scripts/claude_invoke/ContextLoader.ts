import * as fs from 'fs';
import * as path from 'path';

const ROLES_DIR = '.github/workflows/config/roles';
const SKILLS_DIR = '.github/workflows/skills';

export interface ContextLoaderConfig {
  defaultModel: string;
  modelsOverride: Record<string, string>;
  maxTurns: number;
  timeoutMinutes: number;
  skills: Record<string, string[]>;
  plugins: Record<string, string[]>;
}

export interface ContextLoaderResult {
  context: string;
  role: string;
  skills: string[];
  plugins: string[];
}

/** Nạp role prompt (.md) và skill (.md) vào chuỗi context */
export class ContextLoader {
  static rolesDir = path.resolve(process.cwd(), ROLES_DIR);
  static skillsDir = path.resolve(process.cwd(), SKILLS_DIR);

  /** Đọc file role prompt và kết hợp với skill */
  public static loadContext(
    role: string,
    config: ContextLoaderConfig,
  ): ContextLoaderResult {
    let context = '';
    const skills: string[] = [];
    const plugins: string[] = [];

    // Nạp role prompt
    const roleFile = path.join(ContextLoader.rolesDir, `${role}.md`);
    if (fs.existsSync(roleFile)) {
      const roleContent = fs.readFileSync(roleFile, 'utf-8');
      context += '\n--- PROMPT ROLE: ' + role + ' ---\n';
      context += roleContent;
    }

    // Nạp skills theo role (các file .md theo thứ tự trong config)
    const skillFiles =
      config.skills[role] !== undefined ? config.skills[role] : [];
    for (const skillName of skillFiles) {
      const skillFile = path.join(ContextLoader.skillsDir, `${skillName}.md`);
      if (fs.existsSync(skillFile)) {
        const skillContent = fs.readFileSync(skillFile, 'utf-8');
        context += '\n--- SKILL: ' + skillName + ' ---\n';
        context += skillContent;
        skills.push(skillName);
      }
    }

    // Nạp plugins theo role (các tên plugin theo thứ tự trong config)
    const pluginNames =
      config.plugins[role] !== undefined ? config.plugins[role] : [];
    for (const pluginName of pluginNames) {
      plugins.push(pluginName);
    }

    return {
      context,
      role,
      skills,
      plugins,
    };
  }
}
